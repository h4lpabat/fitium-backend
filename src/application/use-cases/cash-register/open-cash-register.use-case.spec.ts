import { CashRegisterErrorCode } from 'src/application/errors/cash-register-error-codes';
import { Prisma } from 'src/generated/prisma/client';
import { PrismaCashRegisterRepository } from 'src/infrastructure/persistence/prisma/prisma-cash-register.repository';
import { PrismaService } from 'src/prisma/prisma.service';
import { OpenCashRegisterUseCase } from './open-cash-register.use-case';

const USER_ID = '22222222-2222-4222-8222-222222222222';
const CASH_ID = '55555555-5555-4555-8555-555555555555';

function openRecord() {
  return {
    id: CASH_ID,
    openedById: USER_ID,
    closedById: null,
    openedAt: new Date(),
    closedAt: null,
    initialAmount: 50_000,
    expectedAmount: null,
    countedAmount: null,
    status: 'OPEN',
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

/** Repositorio Prisma real sobre un cliente simulado (pasa por el mapper). */
function setup() {
  const delegate = { findFirst: jest.fn(), create: jest.fn() };
  const repository = new PrismaCashRegisterRepository({
    cashRegister: delegate,
  } as unknown as PrismaService);

  return { delegate, useCase: new OpenCashRegisterUseCase(repository) };
}

describe('OpenCashRegisterUseCase', () => {
  it('abre la caja si no hay otra abierta', async () => {
    const { delegate, useCase } = setup();
    delegate.findFirst.mockResolvedValue(null);
    delegate.create.mockResolvedValue(openRecord());

    const result = await useCase.execute(USER_ID, { initialAmount: 50_000 });

    expect(result.isSuccess()).toBe(true);
    expect(result.getValue().id).toBe(CASH_ID);
  });

  it('pre-chequeo: ya hay una abierta -> 409 CASH_REGISTER_ALREADY_OPEN', async () => {
    const { delegate, useCase } = setup();
    delegate.findFirst.mockResolvedValue(openRecord());

    const result = await useCase.execute(USER_ID, { initialAmount: 50_000 });

    expect(result.getError().kind).toBe('CONFLICT');
    expect(result.getError().code).toBe(CashRegisterErrorCode.ALREADY_OPEN);
    expect(delegate.create).not.toHaveBeenCalled();
  });

  it('apertura concurrente: el índice único devuelve P2002 -> 409 CASH_REGISTER_ALREADY_OPEN', async () => {
    const { delegate, useCase } = setup();
    // Ambas aperturas pasaron el pre-chequeo; la BD rechaza la segunda.
    delegate.findFirst.mockResolvedValue(null);
    delegate.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError(
        'Unique constraint failed on the constraint: `cash_registers_single_open`',
        { code: 'P2002', clientVersion: 'test' },
      ),
    );

    const result = await useCase.execute(USER_ID, { initialAmount: 50_000 });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().kind).toBe('CONFLICT');
    expect(result.getError().code).toBe(CashRegisterErrorCode.ALREADY_OPEN);
  });

  it('otros fallos de BD no se disfrazan de conflicto', async () => {
    const { delegate, useCase } = setup();
    delegate.findFirst.mockResolvedValue(null);
    delegate.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('FK', {
        code: 'P2003',
        clientVersion: 'test',
      }),
    );

    const result = await useCase.execute(USER_ID, { initialAmount: 50_000 });

    expect(result.getError().code).not.toBe(CashRegisterErrorCode.ALREADY_OPEN);
  });
});
