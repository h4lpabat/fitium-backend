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
const OTHER_USER_ID = '23333333-2222-4222-8222-222222222222';
const CASH_ID = '55555555-5555-4555-8555-555555555555';
const CUSTOMER_ID = '66666666-6666-4666-8666-666666666666';
const SALE_ID = '77777777-7777-4777-8777-777777777777';
const OTHER_SALE_ID = '78888888-7777-4777-8777-777777777777';
const PAYMENT_ID = '88888888-8888-4888-8888-888888888888';
const WINNER_PAYMENT_ID = '89999999-8888-4888-8888-888888888888';
const KEY = '0f8fad5b-d9cb-469f-a165-70867728950e';

interface SaleRow {
  id: string;
  total: number;
  pendingBalance: number;
  status: SaleStatusEnum;
}

interface StoredPayment {
  payment: Payment;
  idempotencyKey: string | null;
}

/**
 * In-memory "database" restored when the work throws (same semantics as
 * PrismaUnitOfWork). `committedByOthers` simulates rows committed by a
 * concurrent transaction: it is NOT rolled back.
 */
interface Db {
  openCashId: string | null;
  sales: Record<string, SaleRow>;
  payments: StoredPayment[];
}

interface Holder {
  db: Db;
  committedByOthers: StoredPayment[];
}

function makeDb(): Db {
  const sale = (id: string): SaleRow => ({
    id,
    total: 100_000,
    pendingBalance: 60_000,
    status: SaleStatusEnum.PENDING,
  });
  return {
    openCashId: CASH_ID,
    sales: { [SALE_ID]: sale(SALE_ID), [OTHER_SALE_ID]: sale(OTHER_SALE_ID) },
    payments: [],
  };
}

function cloneDb(db: Db): Db {
  return {
    ...db,
    sales: Object.fromEntries(
      Object.entries(db.sales).map(([id, row]) => [id, { ...row }]),
    ),
    payments: [...db.payments],
  };
}

function toSale(row: SaleRow): Sale {
  return Sale.fromPersistence({
    id: row.id,
    saleNumber: 45,
    cashRegisterId: CASH_ID,
    userId: USER_ID,
    customerId: CUSTOMER_ID,
    paymentType: PaymentTypeEnum.INSTALLMENTS,
    total: row.total,
    pendingBalance: row.pendingBalance,
    status: row.status,
    createdAt: new Date(),
    updatedAt: new Date(),
    cancelledAt: null,
    cancelledById: null,
    cancellationReason: null,
  });
}

function persistPayment(id: string, payment: Payment): Payment {
  return Payment.fromPersistence({
    id,
    saleId: payment.saleId,
    cashRegisterId: payment.cashRegisterId,
    userId: payment.userId,
    amount: payment.amount,
    method: payment.method,
    createdAt: new Date('2026-12-10T15:00:00Z'),
    updatedAt: new Date('2026-12-10T15:00:00Z'),
  });
}

function makeRepos(holder: Holder) {
  const ok = <T>(value: T) => Result.ok<T, RepositoryError>(value);

  return {
    userRepository: {
      findById: jest.fn(async () =>
        ok({ id: USER_ID, isActive: true } as never),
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
      lockOpenForSale: jest.fn(async () => ok(true)),
    },
    paymentRepository: {
      lockSaleForPayment: jest.fn(async (saleId: string) =>
        ok(holder.db.sales[saleId] !== undefined),
      ),
      create: jest.fn(
        async (payment: Payment, idempotencyKey?: string | null) => {
          const saved = persistPayment(PAYMENT_ID, payment);
          holder.db.payments.push({
            payment: saved,
            idempotencyKey: idempotencyKey ?? null,
          });
          return ok(saved);
        },
      ),
      findByIdempotencyKey: jest.fn(async (key: string) =>
        ok(
          [...holder.db.payments, ...holder.committedByOthers].find(
            (stored) => stored.idempotencyKey === key,
          )?.payment ?? null,
        ),
      ),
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
  constructor(
    private readonly holder: Holder,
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
      this.holder.db = snapshot;
      return Result.fail(error as Error);
    }
  }
}

function setup() {
  const holder: Holder = { db: makeDb(), committedByOthers: [] };
  const repos = makeRepos(holder);
  const uow = new RollbackUnitOfWork(
    holder,
    repos as unknown as UnitOfWorkRepositories,
  );
  const logger = new FakeAppLogger();
  return {
    holder,
    repos,
    logger,
    useCase: new RegisterInstallmentPaymentUseCase(uow, logger),
  };
}

const input = (overrides: Record<string, unknown> = {}) => ({
  saleId: SALE_ID,
  amount: 20_000,
  method: PaymentMethodEnum.CASH,
  idempotencyKey: KEY,
  ...overrides,
});

function writeCalls(repos: ReturnType<typeof makeRepos>) {
  return {
    saleUpdates: repos.saleRepository.update.mock.calls.length,
    paymentCreates: repos.paymentRepository.create.mock.calls.length,
  };
}

describe('Installment payment with Idempotency-Key', () => {
  it('stores the key with the payment', async () => {
    const { useCase, holder, repos } = setup();

    const result = await useCase.execute(USER_ID, input());

    expect(result.isSuccess()).toBe(true);
    expect(repos.paymentRepository.create.mock.calls[0][1]).toBe(KEY);
    expect(holder.db.payments[0].idempotencyKey).toBe(KEY);
  });

  it('without a key: create receives null and no lookup is made', async () => {
    const { useCase, repos } = setup();

    const result = await useCase.execute(
      USER_ID,
      input({ idempotencyKey: undefined }),
    );

    expect(result.isSuccess()).toBe(true);
    expect(repos.paymentRepository.create.mock.calls[0][1]).toBeNull();
    expect(repos.paymentRepository.findByIdempotencyKey).not.toHaveBeenCalled();
  });

  it('replay by the same user: same response, balance discounted only once', async () => {
    const { useCase, holder, repos, logger } = setup();
    const first = await useCase.execute(USER_ID, input());
    const before = writeCalls(repos);

    const replay = await useCase.execute(USER_ID, input());

    expect(replay.isSuccess()).toBe(true);
    expect(replay.getValue()).toEqual(first.getValue());
    expect(writeCalls(repos)).toEqual(before);
    expect(holder.db.sales[SALE_ID].pendingBalance).toBe(40_000);
    expect(holder.db.payments).toHaveLength(1);
    expect(
      logger.entries.filter(
        (entry) => entry.event === 'payment.installment.registered',
      ),
    ).toHaveLength(1);
    expect(
      logger.entries.filter(
        (entry) => entry.event === 'payment.installment.idempotent_replay',
      ),
    ).toHaveLength(1);
  });

  it('replay works even after the cash register was closed', async () => {
    const { useCase, holder } = setup();
    const first = await useCase.execute(USER_ID, input());
    holder.db.openCashId = null;

    const replay = await useCase.execute(USER_ID, input());

    expect(replay.isSuccess()).toBe(true);
    expect(replay.getValue().payment.id).toBe(first.getValue().payment.id);
  });

  it('replay of a payment that settled the sale is not rejected as already paid', async () => {
    const { useCase, repos } = setup();
    await useCase.execute(USER_ID, input({ amount: 60_000 }));

    const replay = await useCase.execute(USER_ID, input({ amount: 60_000 }));

    expect(replay.isSuccess()).toBe(true);
    expect(replay.getValue().sale.status).toBe(SaleStatusEnum.PAID);
    expect(repos.paymentRepository.create).toHaveBeenCalledTimes(1);
  });

  it('key used by another user -> 409 IDEMPOTENCY_KEY_REUSED with no side effects', async () => {
    const { useCase, repos } = setup();
    await useCase.execute(USER_ID, input());
    const before = writeCalls(repos);

    const result = await useCase.execute(OTHER_USER_ID, input());

    expect(result.isFailure()).toBe(true);
    expect(result.getError().kind).toBe('CONFLICT');
    expect(result.getError().code).toBe(
      PaymentErrorCode.IDEMPOTENCY_KEY_REUSED,
    );
    expect(result.getError().code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(writeCalls(repos)).toEqual(before);
  });

  it.each([
    ['different sale', { saleId: OTHER_SALE_ID }],
    ['different amount', { amount: 25_000 }],
    ['different method', { method: PaymentMethodEnum.CARD }],
  ])(
    'same key with a different payload (%s) -> 409 IDEMPOTENCY_KEY_REUSED',
    async (_label, overrides) => {
      const { useCase, repos } = setup();
      await useCase.execute(USER_ID, input());
      const before = writeCalls(repos);

      const result = await useCase.execute(USER_ID, input(overrides));

      expect(result.isFailure()).toBe(true);
      expect(result.getError().code).toBe('IDEMPOTENCY_KEY_REUSED');
      expect(writeCalls(repos)).toEqual(before);
    },
  );

  it('sale id case does not matter for the comparison', async () => {
    const { useCase, repos } = setup();
    await useCase.execute(USER_ID, input());

    const replay = await useCase.execute(
      USER_ID,
      input({ saleId: SALE_ID.toUpperCase() }),
    );

    expect(replay.isSuccess()).toBe(true);
    expect(repos.paymentRepository.create).toHaveBeenCalledTimes(1);
  });

  it('race: the unique key loses (P2002) -> re-reads and returns the winner payment, rolling back its own writes', async () => {
    const { useCase, holder, repos, logger } = setup();
    repos.paymentRepository.create.mockImplementationOnce(
      async (payment: Payment) => {
        holder.committedByOthers.push({
          payment: persistPayment(WINNER_PAYMENT_ID, payment),
          idempotencyKey: KEY,
        });
        return Result.fail(
          RepositoryError.duplicate('El registro ya existe', {
            meta: { entity: 'Payment', field: 'idempotency_key' },
          }),
        );
      },
    );

    const result = await useCase.execute(USER_ID, input());

    expect(result.isSuccess()).toBe(true);
    expect(result.getValue().payment.id).toBe(WINNER_PAYMENT_ID);
    // Our balance update was rolled back.
    expect(holder.db.sales[SALE_ID].pendingBalance).toBe(60_000);
    expect(holder.db.payments).toHaveLength(0);
    expect(
      logger.entries.filter(
        (entry) => entry.event === 'payment.installment.idempotent_replay',
      ),
    ).toHaveLength(1);
  });

  it('failure with a key and no payment stored under it -> original error', async () => {
    const { useCase, holder } = setup();
    holder.db.openCashId = null;

    const result = await useCase.execute(USER_ID, input());

    expect(result.isFailure()).toBe(true);
    expect(result.getError().code).toBe(
      PaymentErrorCode.CASH_REGISTER_NOT_OPEN,
    );
  });
});

/**
 * P2: a key originally stored with a (historical) CARD payment. Over HTTP the
 * schema rejects CARD with 400 before the lookup (see
 * idempotency-key.http.spec.ts). Below HTTP, the replay lookup runs before
 * the CASH|TRANSFER rule, so the stored payment is returned without writes.
 */
describe('Installment payment replay of a key stored with a historical CARD payment', () => {
  it('returns the stored CARD payment with no writes (replay runs before the method rule)', async () => {
    const { useCase, holder, repos } = setup();
    holder.db.payments.push({
      payment: Payment.fromPersistence({
        id: PAYMENT_ID,
        saleId: SALE_ID,
        cashRegisterId: CASH_ID,
        userId: USER_ID,
        amount: 20_000,
        method: PaymentMethodEnum.CARD,
        createdAt: new Date('2026-12-10T15:00:00Z'),
        updatedAt: new Date('2026-12-10T15:00:00Z'),
      }),
      idempotencyKey: KEY,
    });
    const before = writeCalls(repos);

    const replay = await useCase.execute(
      USER_ID,
      input({ method: PaymentMethodEnum.CARD }),
    );

    expect(replay.isSuccess()).toBe(true);
    expect(replay.getValue().payment).toMatchObject({
      id: PAYMENT_ID,
      method: PaymentMethodEnum.CARD,
    });
    expect(writeCalls(repos)).toEqual(before);
  });

  it('a new CARD request under a fresh key is rejected by the domain rule', async () => {
    const { useCase, repos } = setup();

    const result = await useCase.execute(
      USER_ID,
      input({ method: PaymentMethodEnum.CARD }),
    );

    expect(result.isFailure()).toBe(true);
    expect(result.getError().code).toBe('PAYMENT_METHOD_NOT_ACCEPTED');
    expect(repos.paymentRepository.create).not.toHaveBeenCalled();
  });
});
