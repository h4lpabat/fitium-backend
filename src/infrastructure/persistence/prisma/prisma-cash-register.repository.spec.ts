import { PrismaService } from 'src/prisma/prisma.service';
import { PrismaCashRegisterRepository } from './prisma-cash-register.repository';

const CASH_ID = '55555555-5555-4555-8555-555555555555';
const USER_ID = '22222222-2222-4222-8222-222222222222';

function setup() {
  /** Cliente de la transacción de solo lectura del resumen. */
  const tx = {
    $executeRaw: jest.fn(async () => 0),
    payment: { groupBy: jest.fn() },
    sale: { groupBy: jest.fn() },
  };
  const prisma = {
    $queryRaw: jest.fn(),
    $transaction: jest.fn(
      async (work: (client: typeof tx) => Promise<unknown>) => work(tx),
    ),
    cashRegister: { updateMany: jest.fn(), update: jest.fn() },
    payment: { aggregate: jest.fn(), groupBy: jest.fn() },
    sale: { groupBy: jest.fn() },
  };

  return {
    prisma,
    tx,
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

  describe('getSummaryTotals', () => {
    it('agrupa en BD pagos por método (mismo filtro que sumCashPayments) y ventas por estado', async () => {
      const { repository, tx } = setup();
      tx.payment.groupBy.mockResolvedValue([
        { method: 'CASH', _sum: { amount: 120_000 } },
        { method: 'TRANSFER', _sum: { amount: 50_000 } },
      ]);
      tx.sale.groupBy.mockResolvedValue([
        { status: 'PAID', _count: { _all: 3 }, _sum: { pendingBalance: 0 } },
        {
          status: 'PENDING',
          _count: { _all: 2 },
          _sum: { pendingBalance: 70_000 },
        },
        {
          status: 'CANCELLED',
          _count: { _all: 1 },
          _sum: { pendingBalance: 40_000 },
        },
      ]);

      const result = await repository.getSummaryTotals(CASH_ID.toUpperCase());

      expect(result.getValue()).toEqual({
        paymentsByMethod: { CASH: 120_000, CARD: 0, TRANSFER: 50_000 },
        salesCount: 5,
        cancelledSalesCount: 1,
        pendingBalanceTotal: 70_000,
      });
      expect(tx.payment.groupBy).toHaveBeenCalledWith({
        by: ['method'],
        _sum: { amount: true },
        where: {
          cashRegisterId: CASH_ID,
          sale: { status: { not: 'CANCELLED' } },
        },
      });
      expect(tx.sale.groupBy).toHaveBeenCalledWith({
        by: ['status'],
        _count: { _all: true },
        _sum: { pendingBalance: true },
        where: { cashRegisterId: CASH_ID },
      });
    });

    it('funciona sobre un cliente de transacción (withTransaction, sin $transaction): agregaciones en serie sobre ese cliente', async () => {
      const { repository, prisma } = setup();
      const order: string[] = [];
      const txClient = {
        payment: {
          groupBy: jest.fn(async () => {
            order.push('payments');
            return [{ method: 'CASH', _sum: { amount: 10_000 } }];
          }),
        },
        sale: {
          groupBy: jest.fn(async () => {
            order.push('sales');
            return [
              {
                status: 'PAID',
                _count: { _all: 1 },
                _sum: { pendingBalance: 0 },
              },
            ];
          }),
        },
      };
      const scoped = repository.withTransaction(
        txClient as unknown as Parameters<typeof repository.withTransaction>[0],
      );

      const result = await scoped.getSummaryTotals(CASH_ID);

      expect(result.isSuccess()).toBe(true);
      expect(result.getValue()).toEqual({
        paymentsByMethod: { CASH: 10_000, CARD: 0, TRANSFER: 0 },
        salesCount: 1,
        cancelledSalesCount: 0,
        pendingBalanceTotal: 0,
      });
      expect(order).toEqual(['payments', 'sales']);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('las dos agregaciones van en UNA transacción REPEATABLE READ de solo lectura (misma instantánea), en serie y sobre el cliente de la transacción', async () => {
      const { repository, prisma, tx } = setup();
      const order: string[] = [];
      tx.$executeRaw.mockImplementation(async () => {
        order.push('readOnly');
        return 0;
      });
      tx.payment.groupBy.mockImplementation(async () => {
        order.push('payments');
        return [];
      });
      tx.sale.groupBy.mockImplementation(async () => {
        order.push('sales');
        return [];
      });

      const result = await repository.getSummaryTotals(CASH_ID);

      expect(result.isSuccess()).toBe(true);
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), {
        isolationLevel: 'RepeatableRead',
      });
      const { text } = sqlOf(tx.$executeRaw.mock.calls[0] as unknown[]);
      expect(text).toBe('SET TRANSACTION READ ONLY');
      expect(order).toEqual(['readOnly', 'payments', 'sales']);
      // Nada se lee fuera de la transacción.
      expect(prisma.payment.groupBy).not.toHaveBeenCalled();
      expect(prisma.sale.groupBy).not.toHaveBeenCalled();
    });

    it('sin pagos ni ventas -> todo a 0', async () => {
      const { repository, tx } = setup();
      tx.payment.groupBy.mockResolvedValue([]);
      tx.sale.groupBy.mockResolvedValue([]);

      const result = await repository.getSummaryTotals(CASH_ID);

      expect(result.getValue()).toEqual({
        paymentsByMethod: { CASH: 0, CARD: 0, TRANSFER: 0 },
        salesCount: 0,
        cancelledSalesCount: 0,
        pendingBalanceTotal: 0,
      });
    });

    it('id inválido -> error de validación sin consultar', async () => {
      const { repository, prisma, tx } = setup();

      const result = await repository.getSummaryTotals('no-uuid');

      expect(result.isFailure()).toBe(true);
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(tx.payment.groupBy).not.toHaveBeenCalled();
      expect(tx.sale.groupBy).not.toHaveBeenCalled();
    });

    it('fallo de BD -> RepositoryError', async () => {
      const { repository, tx } = setup();
      tx.payment.groupBy.mockRejectedValue(new Error('boom'));
      tx.sale.groupBy.mockResolvedValue([]);

      const result = await repository.getSummaryTotals(CASH_ID);

      expect(result.isFailure()).toBe(true);
    });
  });
});
