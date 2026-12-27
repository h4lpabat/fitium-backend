import { AuthErrorCode } from 'src/application/errors/error-codes';
import { PaymentErrorCode } from 'src/application/errors/payment-error-codes';
import { FakeAppLogger } from 'src/application/shared/testing/fake-app-logger';
import {
  UnitOfWork,
  UnitOfWorkRepositories,
} from 'src/application/shared/unit-of-work';
import { Payment } from 'src/domain/entities/payment.entity';
import {
  PaymentMethodEnum,
  PaymentTypeEnum,
  Sale,
  SaleStatusEnum,
} from 'src/domain/entities/sale.entity';
import { RepositoryError } from 'src/domain/errors/repository.error';
import { Result } from 'src/shared/result';
import { RegisterInstallmentPaymentUseCase } from './register-installment-payment.use-case';

const USER_ID = '22222222-2222-4222-8222-222222222222';
const CASH_ID = '55555555-5555-4555-8555-555555555555';
const SALE_CASH_ID = '44444444-4444-4444-8444-444444444444';
const CUSTOMER_ID = '66666666-6666-4666-8666-666666666666';
const SALE_ID = '77777777-7777-4777-8777-777777777777';
const MISSING_SALE_ID = '99999999-9999-4999-8999-999999999999';
const PAYMENT_ID = '88888888-8888-4888-8888-888888888888';

interface SaleRow {
  id: string;
  paymentType: PaymentTypeEnum;
  total: number;
  pendingBalance: number;
  status: SaleStatusEnum;
}

/**
 * "Base de datos" en memoria. El UnitOfWork falso toma una copia antes del
 * trabajo y la restaura si el callback lanza: misma semántica que
 * PrismaUnitOfWork (rollback solo si lanza).
 */
interface Db {
  userActive: boolean;
  userExists: boolean;
  openCashId: string | null;
  /** Simula que la caja se cerró entre `findOpen` y el bloqueo. */
  cashLockable: boolean;
  sales: Record<string, SaleRow>;
  payments: Payment[];
}

function makeDb(): Db {
  return {
    userActive: true,
    userExists: true,
    openCashId: CASH_ID,
    cashLockable: true,
    sales: {
      [SALE_ID]: {
        id: SALE_ID,
        paymentType: PaymentTypeEnum.INSTALLMENTS,
        total: 100_000,
        pendingBalance: 60_000,
        status: SaleStatusEnum.PENDING,
      },
    },
    payments: [],
  };
}

function cloneDb(db: Db): Db {
  return {
    ...db,
    sales: Object.fromEntries(
      Object.entries(db.sales).map(([k, v]) => [k, { ...v }]),
    ),
    payments: [...db.payments],
  };
}

function toSale(row: SaleRow): Sale {
  const cancelled = row.status === SaleStatusEnum.CANCELLED;
  return Sale.fromPersistence({
    id: row.id,
    saleNumber: 45,
    cashRegisterId: SALE_CASH_ID,
    userId: USER_ID,
    customerId: CUSTOMER_ID,
    paymentType: row.paymentType,
    total: row.total,
    pendingBalance: row.pendingBalance,
    status: row.status,
    createdAt: new Date(),
    updatedAt: new Date(),
    cancelledAt: cancelled ? new Date() : null,
    cancelledById: cancelled ? USER_ID : null,
    cancellationReason: cancelled ? 'Cliente desistió' : null,
  });
}

function makeRepos(holder: { db: Db }) {
  const ok = <T>(v: T) => Result.ok<T, RepositoryError>(v);

  return {
    userRepository: {
      findById: jest.fn(async () =>
        ok(
          holder.db.userExists
            ? ({ id: USER_ID, isActive: holder.db.userActive } as never)
            : null,
        ),
      ),
    },
    cashRegisterRepository: {
      findOpen: jest.fn(async () =>
        ok(
          holder.db.openCashId === null
            ? null
            : ({ id: holder.db.openCashId } as never),
        ),
      ),
      lockOpenForSale: jest.fn(async () => ok(holder.db.cashLockable)),
    },
    paymentRepository: {
      lockSaleForPayment: jest.fn(async (saleId: string) =>
        ok(holder.db.sales[saleId] !== undefined),
      ),
      create: jest.fn(async (payment: Payment) => {
        const saved = Payment.fromPersistence({
          id: PAYMENT_ID,
          saleId: payment.saleId,
          cashRegisterId: payment.cashRegisterId,
          userId: payment.userId,
          amount: payment.amount,
          method: payment.method,
          createdAt: new Date(),
          updatedAt: new Date(),
        });
        holder.db.payments.push(saved);
        return ok(saved);
      }),
    },
    saleRepository: {
      findById: jest.fn(async (saleId: string) => {
        const row = holder.db.sales[saleId];
        return ok(row ? toSale(row) : null);
      }),
      update: jest.fn(async (sale: Sale) => {
        const row = holder.db.sales[sale.id as string];
        row.pendingBalance = sale.pendingBalance;
        row.status = sale.status;
        return ok(toSale(row));
      }),
    },
  };
}

class RollbackUnitOfWork extends UnitOfWork {
  public threw = false;

  constructor(
    private readonly holder: { db: Db },
    private readonly repos: UnitOfWorkRepositories,
  ) {
    super();
  }

  async execute<T>(
    work: (repos: UnitOfWorkRepositories) => Promise<T>,
  ): Promise<Result<T, Error>> {
    const snapshot = cloneDb(this.holder.db);
    try {
      return Result.ok(await work(this.repos));
    } catch (error) {
      this.threw = true;
      this.holder.db = snapshot;
      return Result.fail(error as Error);
    }
  }
}

function setup(mutate?: (db: Db) => void) {
  const holder = { db: makeDb() };
  mutate?.(holder.db);
  const repos = makeRepos(holder);
  const uow = new RollbackUnitOfWork(
    holder,
    repos as unknown as UnitOfWorkRepositories,
  );
  const logger = new FakeAppLogger();
  return {
    holder,
    repos,
    uow,
    logger,
    useCase: new RegisterInstallmentPaymentUseCase(uow, logger),
  };
}

const input = (amount: number, saleId = SALE_ID) => ({
  saleId,
  amount,
  method: PaymentMethodEnum.CASH,
});

describe('RegisterInstallmentPaymentUseCase', () => {
  it('registra un abono parcial: descuenta el saldo y la venta sigue PENDING', async () => {
    const { useCase, holder, uow } = setup();

    const result = await useCase.execute(USER_ID, input(20_000));

    expect(result.isSuccess()).toBe(true);
    const out = result.getValue();
    expect(out.payment).toEqual(
      expect.objectContaining({
        id: PAYMENT_ID,
        saleId: SALE_ID,
        // La caja ABIERTA, no la caja original de la venta.
        cashRegisterId: CASH_ID,
        userId: USER_ID,
        amount: 20_000,
        method: PaymentMethodEnum.CASH,
      }),
    );
    expect(out.sale).toEqual({
      id: SALE_ID,
      total: 100_000,
      pendingBalance: 40_000,
      status: SaleStatusEnum.PENDING,
    });
    expect(uow.threw).toBe(false);
    expect(holder.db.sales[SALE_ID].pendingBalance).toBe(40_000);
    expect(holder.db.payments).toHaveLength(1);
  });

  it('un abono que liquida el saldo deja la venta PAID', async () => {
    const { useCase, holder } = setup();

    const result = await useCase.execute(USER_ID, input(60_000));

    expect(result.isSuccess()).toBe(true);
    expect(result.getValue().sale.pendingBalance).toBe(0);
    expect(result.getValue().sale.status).toBe(SaleStatusEnum.PAID);
    expect(holder.db.sales[SALE_ID].status).toBe(SaleStatusEnum.PAID);
  });

  it('toma los bloqueos en orden: caja FOR SHARE -> venta FOR UPDATE -> lectura -> escrituras', async () => {
    const { useCase, repos } = setup();

    await useCase.execute(USER_ID, input(10_000));

    const order = [
      repos.cashRegisterRepository.findOpen,
      repos.cashRegisterRepository.lockOpenForSale,
      repos.paymentRepository.lockSaleForPayment,
      repos.saleRepository.findById,
      repos.saleRepository.update,
      repos.paymentRepository.create,
    ].map((fn) => fn.mock.invocationCallOrder[0]);

    for (let i = 1; i < order.length; i++) {
      expect(order[i]).toBeGreaterThan(order[i - 1]);
    }
    expect(repos.cashRegisterRepository.lockOpenForSale).toHaveBeenCalledWith(
      CASH_ID,
    );
    expect(repos.paymentRepository.lockSaleForPayment).toHaveBeenCalledWith(
      SALE_ID,
    );
  });

  it('dos abonos seguidos ven el saldo del anterior (no se paga de más)', async () => {
    const { useCase, holder } = setup();

    const first = await useCase.execute(USER_ID, input(50_000));
    const second = await useCase.execute(USER_ID, input(50_000));

    expect(first.isSuccess()).toBe(true);
    expect(second.isFailure()).toBe(true);
    expect(second.getError().code).toBe(
      PaymentErrorCode.AMOUNT_EXCEEDS_BALANCE,
    );
    expect(holder.db.sales[SALE_ID].pendingBalance).toBe(10_000);
    expect(holder.db.payments).toHaveLength(1);
  });

  describe('fallos: siempre LANZA dentro del callback (rollback) y no escribe', () => {
    const cases: Array<{
      name: string;
      mutate?: (db: Db) => void;
      amount?: number;
      saleId?: string;
      kind: string;
      code: string;
    }> = [
      {
        name: 'venta de contado (no a plazos)',
        mutate: (db) => {
          db.sales[SALE_ID] = {
            ...db.sales[SALE_ID],
            paymentType: PaymentTypeEnum.CASH,
            pendingBalance: 0,
            status: SaleStatusEnum.PAID,
          };
        },
        kind: 'CONFLICT',
        code: PaymentErrorCode.SALE_NOT_INSTALLMENTS,
      },
      {
        name: 'venta cancelada',
        mutate: (db) => {
          db.sales[SALE_ID].status = SaleStatusEnum.CANCELLED;
        },
        kind: 'CONFLICT',
        code: PaymentErrorCode.SALE_CANCELLED,
      },
      {
        name: 'venta ya pagada',
        mutate: (db) => {
          db.sales[SALE_ID].pendingBalance = 0;
          db.sales[SALE_ID].status = SaleStatusEnum.PAID;
        },
        kind: 'CONFLICT',
        code: PaymentErrorCode.SALE_ALREADY_PAID,
      },
      {
        name: 'monto mayor que el saldo',
        amount: 60_001,
        kind: 'VALIDATION',
        code: PaymentErrorCode.AMOUNT_EXCEEDS_BALANCE,
      },
      {
        name: 'monto con centavos',
        amount: 100.5,
        kind: 'VALIDATION',
        code: 'INVALID_AMOUNT',
      },
      {
        name: 'sin caja abierta',
        mutate: (db) => {
          db.openCashId = null;
        },
        kind: 'CONFLICT',
        code: PaymentErrorCode.CASH_REGISTER_NOT_OPEN,
      },
      {
        name: 'la caja se cerró antes del bloqueo',
        mutate: (db) => {
          db.cashLockable = false;
        },
        kind: 'CONFLICT',
        code: PaymentErrorCode.CASH_REGISTER_NOT_OPEN,
      },
      {
        name: 'venta inexistente',
        saleId: MISSING_SALE_ID,
        kind: 'NOT_FOUND',
        code: PaymentErrorCode.SALE_NOT_FOUND,
      },
      {
        name: 'usuario inexistente',
        mutate: (db) => {
          db.userExists = false;
        },
        kind: 'NOT_FOUND',
        code: PaymentErrorCode.USER_NOT_FOUND,
      },
      {
        name: 'usuario desactivado',
        mutate: (db) => {
          db.userActive = false;
        },
        kind: 'FORBIDDEN',
        code: AuthErrorCode.INACTIVE_ACCOUNT,
      },
    ];

    it.each(cases)('$name', async (c) => {
      const { useCase, holder, uow, repos } = setup(c.mutate);
      const before = cloneDb(holder.db);

      const result = await useCase.execute(
        USER_ID,
        input(c.amount ?? 10_000, c.saleId),
      );

      expect(result.isFailure()).toBe(true);
      expect(result.getError().kind).toBe(c.kind);
      expect(result.getError().code).toBe(c.code);
      expect(uow.threw).toBe(true);
      expect(holder.db.sales).toEqual(before.sales);
      expect(holder.db.payments).toHaveLength(0);
      expect(repos.saleRepository.update).not.toHaveBeenCalled();
      expect(repos.paymentRepository.create).not.toHaveBeenCalled();
    });

    it('sin caja abierta no llega a bloquear la venta', async () => {
      const { useCase, repos } = setup((db) => {
        db.openCashId = null;
      });

      await useCase.execute(USER_ID, input(10_000));

      expect(
        repos.cashRegisterRepository.lockOpenForSale,
      ).not.toHaveBeenCalled();
      expect(repos.paymentRepository.lockSaleForPayment).not.toHaveBeenCalled();
    });

    it('si falla la creación del pago revierte también el saldo de la venta', async () => {
      const { useCase, holder, uow, repos } = setup();
      repos.paymentRepository.create.mockImplementationOnce(async () =>
        Result.fail<Payment, RepositoryError>(
          RepositoryError.unavailable('caída'),
        ),
      );

      const result = await useCase.execute(USER_ID, input(10_000));

      expect(result.isFailure()).toBe(true);
      expect(result.getError().kind).toBe('INFRASTRUCTURE');
      expect(uow.threw).toBe(true);
      expect(repos.saleRepository.update).toHaveBeenCalled();
      // El snapshot se restauró: el saldo vuelve al valor original.
      expect(holder.db.sales[SALE_ID].pendingBalance).toBe(60_000);
      expect(holder.db.payments).toHaveLength(0);
    });
  });
});

describe('RegisterInstallmentPaymentUseCase: logs', () => {
  it('logger roto tras el commit: la operación igual responde éxito (sin 500 ni reintento duplicado)', async () => {
    const { useCase, logger } = setup();
    logger.breakWith(new Error('logger roto'));

    const result = await useCase.execute(USER_ID, {
      saleId: SALE_ID,
      amount: 20_000,
      method: PaymentMethodEnum.TRANSFER,
    });

    expect(result.isSuccess()).toBe(true);
    expect(logger.events()).toEqual(['payment.installment.registered']);
  });

  it('abono parcial: un solo payment.installment.registered (info) DESPUÉS de confirmar, con las claves exactas', async () => {
    const { useCase, logger } = setup();

    const result = await useCase.execute(USER_ID, {
      saleId: SALE_ID,
      amount: 20_000,
      method: PaymentMethodEnum.TRANSFER,
    });

    expect(result.isSuccess()).toBe(true);
    expect(logger.events()).toEqual(['payment.installment.registered']);
    const entry = logger.find('payment.installment.registered');
    expect(entry?.level).toBe('info');
    expect(entry?.data).toEqual({
      paymentId: PAYMENT_ID,
      saleId: SALE_ID,
      // La caja ABIERTA donde entra el dinero, no la caja original.
      cashRegisterId: CASH_ID,
      amount: 20_000,
      method: PaymentMethodEnum.TRANSFER,
      pendingBalance: 40_000,
      saleStatus: SaleStatusEnum.PENDING,
    });
  });

  it('abono que liquida: pendingBalance 0 y saleStatus PAID', async () => {
    const { useCase, logger } = setup();

    await useCase.execute(USER_ID, input(60_000));

    expect(logger.find('payment.installment.registered')?.data).toMatchObject({
      amount: 60_000,
      pendingBalance: 0,
      saleStatus: SaleStatusEnum.PAID,
    });
  });

  it('fallo al guardar el pago (rollback): sin registered, con payment.installment.failed (warn) sin el error', async () => {
    const { useCase, logger, repos } = setup();
    repos.paymentRepository.create.mockResolvedValueOnce(
      Result.fail(RepositoryError.timeout()),
    );

    const result = await useCase.execute(USER_ID, input(20_000));

    expect(result.isFailure()).toBe(true);
    expect(logger.events()).toEqual(['payment.installment.failed']);
    const entry = logger.find('payment.installment.failed');
    expect(entry?.level).toBe('warn');
    expect(entry?.data).toEqual({ saleId: SALE_ID, code: 'TIMEOUT' });
    expect(entry?.error).toBeUndefined();
  });

  it('excepción inesperada -> payment.installment.failed con PAYMENT_CREATE_FAILED', async () => {
    const { useCase, logger, repos } = setup();
    repos.saleRepository.update.mockRejectedValueOnce(new Error('kaput'));

    const result = await useCase.execute(USER_ID, input(20_000));

    expect(result.getError().code).toBe(PaymentErrorCode.CREATE_FAILED);
    expect(logger.events()).toEqual(['payment.installment.failed']);
    expect(logger.find('payment.installment.failed')?.data).toEqual({
      saleId: SALE_ID,
      code: PaymentErrorCode.CREATE_FAILED,
    });
  });

  it('rechazos de negocio y validaciones (sin caja, monto excedido, venta inexistente): ningún log', async () => {
    const noCash = setup((db) => {
      db.openCashId = null;
    });
    await noCash.useCase.execute(USER_ID, input(10_000));
    expect(noCash.logger.entries).toEqual([]);

    const exceeds = setup();
    await exceeds.useCase.execute(USER_ID, input(999_999));
    expect(exceeds.logger.entries).toEqual([]);

    const missing = setup();
    await missing.useCase.execute(USER_ID, input(10_000, MISSING_SALE_ID));
    expect(missing.logger.entries).toEqual([]);
  });
});

describe('RegisterInstallmentPaymentUseCase: payment method rule (domain)', () => {
  it('a CARD installment -> VALIDATION PAYMENT_METHOD_NOT_ACCEPTED, sale untouched and no payment written', async () => {
    const { useCase, holder, repos } = setup();
    const before = cloneDb(holder.db);

    const result = await useCase.execute(USER_ID, {
      ...input(10_000),
      method: PaymentMethodEnum.CARD,
    });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().kind).toBe('VALIDATION');
    expect(result.getError().code).toBe('PAYMENT_METHOD_NOT_ACCEPTED');
    expect(result.getError().message).toBe(
      'Solo se aceptan pagos en efectivo o transferencia',
    );
    expect(holder.db.sales).toEqual(before.sales);
    expect(holder.db.payments).toHaveLength(0);
    expect(repos.saleRepository.update).not.toHaveBeenCalled();
    expect(repos.paymentRepository.create).not.toHaveBeenCalled();
  });

  it('a TRANSFER installment is accepted', async () => {
    const { useCase } = setup();

    const result = await useCase.execute(USER_ID, {
      ...input(10_000),
      method: PaymentMethodEnum.TRANSFER,
    });

    expect(result.isSuccess()).toBe(true);
  });
});
