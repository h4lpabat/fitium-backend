import { CashRegisterErrorCode } from 'src/application/errors/cash-register-error-codes';
import { FakeAppLogger } from 'src/application/shared/testing/fake-app-logger';
import { Prisma } from 'src/generated/prisma/client';
import { PrismaCashRegisterRepository } from 'src/infrastructure/persistence/prisma/prisma-cash-register.repository';
import { PrismaService } from 'src/prisma/prisma.service';
import { OpenCashRegisterUseCase } from './open-cash-register.use-case';

const USER_ID = '22222222-2222-4222-8222-222222222222';
const CASH_ID = '55555555-5555-4555-8555-555555555555';

function openRecord() {
  return {
    id: CASH_ID,
    registerNumber: 12,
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
  const delegate = {
    findFirst: jest.fn(),
    create: jest.fn(),
    aggregate: jest.fn<Promise<{ _max: { registerNumber: number | null } }>, []>(
      async () => ({ _max: { registerNumber: 11 } }),
    ),
  };
  const repository = new PrismaCashRegisterRepository({
    cashRegister: delegate,
  } as unknown as PrismaService);

  const logger = new FakeAppLogger();

  return {
    delegate,
    logger,
    useCase: new OpenCashRegisterUseCase(repository, logger),
  };
}

describe('OpenCashRegisterUseCase', () => {
  it('abre la caja si no hay otra abierta', async () => {
    const { delegate, useCase } = setup();
    delegate.findFirst.mockResolvedValue(null);
    delegate.create.mockResolvedValue(openRecord());

    const result = await useCase.execute(USER_ID, { initialAmount: 50_000 });

    expect(result.isSuccess()).toBe(true);
    expect(result.getValue().id).toBe(CASH_ID);
    expect(result.getValue().registerNumber).toBe(12);
  });

  it.each([
    ['the next number after the last register', 11, 12],
    ['number 1 for the first register', null, 1],
  ])('gives %s', async (_case, lastNumber, expectedNumber) => {
    const { delegate, useCase } = setup();
    delegate.findFirst.mockResolvedValue(null);
    delegate.aggregate.mockResolvedValue({
      _max: { registerNumber: lastNumber },
    });
    delegate.create.mockResolvedValue(openRecord());

    await useCase.execute(USER_ID, { initialAmount: 50_000 });

    expect(delegate.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ registerNumber: expectedNumber }),
    });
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

  describe('logs', () => {
    it('logger roto tras el commit: la operación igual responde éxito (sin 500 ni reintento duplicado)', async () => {
      const { delegate, logger, useCase } = setup();
      delegate.findFirst.mockResolvedValue(null);
      delegate.create.mockResolvedValue(openRecord());
      logger.breakWith(new Error('logger roto'));

      const result = await useCase.execute(USER_ID, { initialAmount: 50_000 });

      expect(result.isSuccess()).toBe(true);
      expect(logger.events()).toEqual(['cash_register.opened']);
    });

    it('apertura correcta: info cash_register.opened con id y monto inicial', async () => {
      const { delegate, logger, useCase } = setup();
      delegate.findFirst.mockResolvedValue(null);
      delegate.create.mockResolvedValue(openRecord());

      await useCase.execute(USER_ID, { initialAmount: 50_000 });

      expect(logger.entries).toEqual([
        {
          level: 'info',
          event: 'cash_register.opened',
          data: { cashRegisterId: CASH_ID, initialAmount: 50_000 },
          error: undefined,
        },
      ]);
    });

    it('pre-chequeo: warn cash_register.open.rejected con la caja ya abierta y sin opened', async () => {
      const { delegate, logger, useCase } = setup();
      delegate.findFirst.mockResolvedValue(openRecord());

      await useCase.execute(USER_ID, { initialAmount: 50_000 });

      expect(logger.entries).toEqual([
        {
          level: 'warn',
          event: 'cash_register.open.rejected',
          data: {
            code: CashRegisterErrorCode.ALREADY_OPEN,
            openCashRegisterId: CASH_ID,
          },
          error: undefined,
        },
      ]);
    });

    it('apertura concurrente (P2002): warn cash_register.open.rejected sin id conocido y sin opened', async () => {
      const { delegate, logger, useCase } = setup();
      delegate.findFirst.mockResolvedValue(null);
      delegate.create.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
          code: 'P2002',
          clientVersion: 'test',
        }),
      );

      await useCase.execute(USER_ID, { initialAmount: 50_000 });

      expect(logger.entries).toEqual([
        {
          level: 'warn',
          event: 'cash_register.open.rejected',
          data: {
            code: CashRegisterErrorCode.ALREADY_OPEN,
            openCashRegisterId: null,
          },
          error: undefined,
        },
      ]);
    });

    it('fallo de infraestructura: warn cash_register.open.failed sin el error ni opened', async () => {
      const { delegate, logger, useCase } = setup();
      delegate.findFirst.mockRejectedValue(new Error('conexión caída'));

      const result = await useCase.execute(USER_ID, { initialAmount: 50_000 });

      expect(logger.has('cash_register.opened')).toBe(false);
      expect(logger.entries).toHaveLength(1);
      const entry = logger.entries[0];
      expect(entry.level).toBe('warn');
      expect(entry.event).toBe('cash_register.open.failed');
      expect(entry.data).toEqual({ code: result.getError().code });
      expect(entry.error).toBeUndefined();
    });

    it('monto inicial inválido (400): no registra nada', async () => {
      const { delegate, logger, useCase } = setup();
      delegate.findFirst.mockResolvedValue(null);

      const result = await useCase.execute(USER_ID, { initialAmount: -1 });

      expect(result.getError().kind).toBe('VALIDATION');
      expect(logger.entries).toEqual([]);
    });
  });
});
