import { PrismaService } from 'src/prisma/prisma.service';
import { PrismaCashRegisterRepository } from './prisma-cash-register.repository';

const CASH_ID = '55555555-5555-4555-8555-555555555555';
const USER_ID = '22222222-2222-4222-8222-222222222222';

function setup() {
  const prisma = {
    $queryRaw: jest.fn(),
    cashRegister: { updateMany: jest.fn(), update: jest.fn() },
    payment: { aggregate: jest.fn() },
  };

  return {
    prisma,
    repository: new PrismaCashRegisterRepository(
      prisma as unknown as PrismaService,
    ),
  };
}

/** Reconstruye el SQL de una llamada a plantilla etiquetada. */
function sqlOf(call: unknown[]): { text: string; values: unknown[] } {
  const [strings, ...values] = call as [TemplateStringsArray, ...unknown[]];
  return { text: strings.join('$?').replace(/\s+/g, ' ').trim(), values };
}

describe('PrismaCashRegisterRepository (venta / cierre)', () => {
  describe('lockOpenForSale', () => {
    it('usa SELECT ... FOR SHARE parametrizado, filtrando status OPEN', async () => {
      const { repository, prisma } = setup();
      prisma.$queryRaw.mockResolvedValue([{ id: CASH_ID }]);

      const result = await repository.lockOpenForSale(CASH_ID.toUpperCase());

      expect(result.getValue()).toBe(true);
      const { text, values } = sqlOf(prisma.$queryRaw.mock.calls[0]);
      expect(text).toBe(
        'SELECT "id" FROM "cash_registers" WHERE "id" = $?::uuid AND "status" = \'OPEN\' FOR SHARE',
      );
      // El id viaja como parámetro (normalizado), nunca concatenado.
      expect(values).toEqual([CASH_ID]);
    });

    it('sin filas (cerrada o inexistente) -> false', async () => {
      const { repository, prisma } = setup();
      prisma.$queryRaw.mockResolvedValue([]);

      const result = await repository.lockOpenForSale(CASH_ID);

      expect(result.getValue()).toBe(false);
    });

    it('id no UUID -> VALIDATION sin consultar (no aborta la transacción)', async () => {
      const { repository, prisma } = setup();

      const result = await repository.lockOpenForSale("x' OR 1=1 --");

      expect(result.getError().code).toBe('VALIDATION');
      expect(prisma.$queryRaw).not.toHaveBeenCalled();
    });
  });

  describe('closeIfOpen', () => {
    it('updateMany condicionado por status OPEN; count 0 -> false', async () => {
      const { repository, prisma } = setup();
      prisma.cashRegister.updateMany.mockResolvedValue({ count: 0 });
      const closedAt = new Date();

      const result = await repository.closeIfOpen({
        id: CASH_ID,
        closedById: USER_ID,
        countedAmount: 5_000,
        closedAt,
      });

      expect(result.getValue()).toBe(false);
      expect(prisma.cashRegister.updateMany).toHaveBeenCalledWith({
        where: { id: CASH_ID, status: 'OPEN' },
        data: {
          status: 'CLOSED',
          closedAt,
          closedById: USER_ID,
          countedAmount: 5_000,
        },
      });
    });

    it('count 1 -> true', async () => {
      const { repository, prisma } = setup();
      prisma.cashRegister.updateMany.mockResolvedValue({ count: 1 });

      const result = await repository.closeIfOpen({
        id: CASH_ID,
        closedById: USER_ID,
        countedAmount: 0,
        closedAt: new Date(),
      });

      expect(result.getValue()).toBe(true);
    });
  });

  describe('sumCashPayments', () => {
    it('agrega en BD solo pagos CASH de ventas no canceladas de la caja', async () => {
      const { repository, prisma } = setup();
      prisma.payment.aggregate.mockResolvedValue({
        _sum: { amount: 180_000 },
      });

      const result = await repository.sumCashPayments(CASH_ID);

      expect(result.getValue()).toBe(180_000);
      expect(prisma.payment.aggregate).toHaveBeenCalledWith({
        _sum: { amount: true },
        where: {
          cashRegisterId: CASH_ID,
          method: 'CASH',
          sale: { status: { not: 'CANCELLED' } },
        },
      });
    });

    it('sin pagos (SUM null) -> 0', async () => {
      const { repository, prisma } = setup();
      prisma.payment.aggregate.mockResolvedValue({ _sum: { amount: null } });

      const result = await repository.sumCashPayments(CASH_ID);

      expect(result.getValue()).toBe(0);
    });
  });
});
