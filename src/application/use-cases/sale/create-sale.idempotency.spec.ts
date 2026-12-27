import { SaleErrorCode } from 'src/application/errors/sale-error-codes';
import { FakeAppLogger } from 'src/application/shared/testing/fake-app-logger';
import {
  UnitOfWork,
  UnitOfWorkRepositories,
} from 'src/application/shared/unit-of-work';
import { InventoryMovement } from 'src/domain/entities/inventory-movement.entity';
import { Payment } from 'src/domain/entities/payment.entity';
import { Product } from 'src/domain/entities/product.entity';
import { SaleItem } from 'src/domain/entities/sale-item.entity';
import {
  PaymentMethodEnum,
  PaymentTypeEnum,
  Sale,
  SaleStatusEnum,
} from 'src/domain/entities/sale.entity';
import { RepositoryError } from 'src/domain/errors/repository.error';
import {
  SaleDetailDraft,
  SalePaymentDraft,
} from 'src/domain/repositories/sale.repository';
import { Result } from 'src/shared/result';
import { CreateCashSaleUseCase } from './create-cash-sale.use-case';
import { CreateInstallmentsSaleUseCase } from './create-installments-sale.use-case';

const USER_ID = '22222222-2222-4222-8222-222222222222';
const OTHER_USER_ID = '23333333-2222-4222-8222-222222222222';
const CASH_ID = '55555555-5555-4555-8555-555555555555';
const OTHER_CASH_ID = '56666666-5555-4555-8555-555555555555';
const CUSTOMER_ID = '66666666-6666-4666-8666-666666666666';
const CATEGORY_ID = '33333333-3333-4333-8333-333333333333';
const SALE_ID = '77777777-7777-4777-8777-777777777777';
const WINNER_SALE_ID = '78888888-7777-4777-8777-777777777777';
const P1 = '11111111-1111-4111-8111-111111111111';
const P2 = '11111111-1111-4111-8111-222222222222';
const KEY = '0f8fad5b-d9cb-469f-a165-70867728950e';

interface StoredSale {
  sale: Sale;
  details: SaleDetailDraft[];
  payments: SalePaymentDraft[];
  idempotencyKey: string | null;
}

/**
 * In-memory "database". The fake UnitOfWork snapshots `db` and restores it
 * if the work throws (same semantics as PrismaUnitOfWork). `committedByOthers`
 * simulates rows committed by a concurrent transaction: it is NOT rolled back.
 */
interface Db {
  cashOpen: boolean;
  stock: Record<string, number>;
  sales: StoredSale[];
  movements: InventoryMovement[];
}

interface Holder {
  db: Db;
  committedByOthers: StoredSale[];
}

function makeDb(): Db {
  return {
    cashOpen: true,
    stock: { [P1]: 10, [P2]: 5 },
    sales: [],
    movements: [],
  };
}

function cloneDb(db: Db): Db {
  return {
    cashOpen: db.cashOpen,
    stock: { ...db.stock },
    sales: [...db.sales],
    movements: [...db.movements],
  };
}

const PRICES: Record<string, number> = { [P1]: 100_000, [P2]: 50_000 };

function toProduct(id: string, stock: number): Product {
  return Product.fromPersistence({
    id,
    categoryId: CATEGORY_ID,
    name: id === P1 ? 'Proteina' : 'Creatina',
    price: PRICES[id],
    stock,
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
}

function persistSale(
  id: string,
  sale: Sale,
  createdAt = new Date('2026-12-10T15:00:00Z'),
): Sale {
  return Sale.fromPersistence({
    id,
    saleNumber: 45,
    cashRegisterId: sale.cashRegisterId,
    userId: sale.userId,
    customerId: sale.customerId,
    paymentType: sale.paymentType,
    total: sale.total,
    pendingBalance: sale.pendingBalance,
    status: sale.status,
    createdAt,
    updatedAt: createdAt,
    cancelledAt: null,
    cancelledById: null,
    cancellationReason: null,
  });
}

function makeRepos(holder: Holder) {
  const ok = <T>(value: T) => Result.ok<T, RepositoryError>(value);
  const allSales = () => [...holder.db.sales, ...holder.committedByOthers];
  const storedById = (saleId: string) =>
    allSales().find((stored) => stored.sale.id === saleId);

  return {
    userRepository: {
      findById: jest.fn(async () =>
        ok({ id: USER_ID, isActive: true } as never),
      ),
    },
    customerRepository: {
      findById: jest.fn(async (id: string) =>
        ok(id === CUSTOMER_ID ? ({ id, isActive: true } as never) : null),
      ),
    },
    cashRegisterRepository: {
      lockOpenForSale: jest.fn(async () => ok(holder.db.cashOpen)),
    },
    productRepository: {
      findById: jest.fn(async (id: string) =>
        ok(
          holder.db.stock[id] === undefined
            ? null
            : toProduct(id, holder.db.stock[id]),
        ),
      ),
      increaseStock: jest.fn(),
      decreaseStock: jest.fn(async (id: string, quantity: number) => {
        if ((holder.db.stock[id] ?? 0) < quantity) {
          return Result.fail<void, RepositoryError>(
            RepositoryError.insufficientStock(),
          );
        }
        holder.db.stock[id] -= quantity;
        return ok<void>(undefined);
      }),
    },
    saleRepository: {
      register: jest.fn(
        async (
          sale: Sale,
          details: SaleDetailDraft[],
          payments: SalePaymentDraft[],
          idempotencyKey?: string | null,
        ) => {
          const saved = persistSale(SALE_ID, sale);
          holder.db.sales.push({
            sale: saved,
            details,
            payments,
            idempotencyKey: idempotencyKey ?? null,
          });
          return ok(saved);
        },
      ),
      findByIdempotencyKey: jest.fn(async (key: string) =>
        ok(
          allSales().find((stored) => stored.idempotencyKey === key)?.sale ??
            null,
        ),
      ),
    },
    saleItemRepository: {
      findBySaleId: jest.fn(async (saleId: string) =>
        ok(
          (storedById(saleId)?.details ?? []).map((detail, index) =>
            SaleItem.fromPersistence({
              id: `9999999${index}-9999-4999-8999-999999999999`,
              saleId,
              productId: detail.productId ?? null,
              planId: detail.planId ?? null,
              description: detail.description,
              quantity: detail.quantity,
              unitPrice: detail.unitPrice,
              subtotal: detail.subtotal,
              createdAt: new Date(),
              updatedAt: new Date(),
            }).getValue(),
          ),
        ),
      ),
    },
    paymentRepository: {
      findBySaleId: jest.fn(async (saleId: string) =>
        ok(
          (storedById(saleId)?.payments ?? []).map((payment, index) =>
            Payment.fromPersistence({
              id: `8888888${index}-8888-4888-8888-888888888888`,
              saleId,
              cashRegisterId: payment.cashRegisterId,
              userId: payment.userId,
              amount: payment.amount,
              method: payment.method,
              createdAt: new Date(),
              updatedAt: new Date(),
            }),
          ),
        ),
      ),
    },
    membershipRepository: {
      findAll: jest.fn(async () => ok([])),
      create: jest.fn(),
      lockCustomer: jest.fn(),
    },
    inventoryMovementRepository: {
      create: jest.fn(async (movement: InventoryMovement) => {
        holder.db.movements.push(movement);
        return ok(movement);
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
    cash: new CreateCashSaleUseCase(uow, logger),
    installments: new CreateInstallmentsSaleUseCase(uow, logger),
  };
}

const cashInput = (overrides: Record<string, unknown> = {}) => ({
  cashRegisterId: CASH_ID,
  items: [
    { productId: P2, quantity: 1 },
    { productId: P1, quantity: 2 },
  ],
  paymentMethod: PaymentMethodEnum.CASH,
  idempotencyKey: KEY,
  ...overrides,
});

function writeCalls(repos: ReturnType<typeof makeRepos>) {
  return {
    decreaseStock: repos.productRepository.decreaseStock.mock.calls.length,
    register: repos.saleRepository.register.mock.calls.length,
    movements: repos.inventoryMovementRepository.create.mock.calls.length,
    memberships: repos.membershipRepository.create.mock.calls.length,
  };
}

describe('Sale creation with Idempotency-Key', () => {
  it('stores the key with the sale in the same register call', async () => {
    const { cash, holder, repos } = setup();

    const result = await cash.execute(USER_ID, cashInput());

    expect(result.isSuccess()).toBe(true);
    expect(repos.saleRepository.register.mock.calls[0][3]).toBe(KEY);
    expect(holder.db.sales[0].idempotencyKey).toBe(KEY);
  });

  it('without a key: register receives null and no lookup is made', async () => {
    const { cash, repos } = setup();

    const result = await cash.execute(
      USER_ID,
      cashInput({ idempotencyKey: undefined }),
    );

    expect(result.isSuccess()).toBe(true);
    expect(repos.saleRepository.register.mock.calls[0][3]).toBeNull();
    expect(repos.saleRepository.findByIdempotencyKey).not.toHaveBeenCalled();
  });

  it('replay by the same user: same output as the first response, with no side effects', async () => {
    const { cash, holder, repos, logger } = setup();
    const first = await cash.execute(USER_ID, cashInput());
    const before = writeCalls(repos);
    const stockBefore = { ...holder.db.stock };

    const replay = await cash.execute(USER_ID, cashInput());

    expect(replay.isSuccess()).toBe(true);
    expect(replay.getValue()).toEqual(first.getValue());
    expect(replay.getValue().saleNumber).toBe(45);
    expect(writeCalls(repos)).toEqual(before);
    expect(holder.db.stock).toEqual(stockBefore);
    expect(holder.db.sales).toHaveLength(1);
    expect(
      logger.entries.filter((entry) => entry.event === 'sale.registered'),
    ).toHaveLength(1);
    expect(
      logger.entries.filter(
        (entry) => entry.event === 'sale.idempotent_replay',
      ),
    ).toHaveLength(1);
  });

  it('replay works even if the cash register was closed after the first sale', async () => {
    const { cash, holder } = setup();
    const first = await cash.execute(USER_ID, cashInput());
    holder.db.cashOpen = false;

    const replay = await cash.execute(USER_ID, cashInput());

    expect(replay.isSuccess()).toBe(true);
    expect(replay.getValue().id).toBe(first.getValue().id);
  });

  it('line order and id case do not matter for the comparison', async () => {
    const { cash, repos } = setup();
    await cash.execute(USER_ID, cashInput());

    const replay = await cash.execute(
      USER_ID,
      cashInput({
        items: [
          { productId: P1.toUpperCase(), quantity: 2 },
          { productId: P2, quantity: 1 },
        ],
      }),
    );

    expect(replay.isSuccess()).toBe(true);
    expect(repos.saleRepository.register).toHaveBeenCalledTimes(1);
  });

  it('key used by another user -> 409 IDEMPOTENCY_KEY_REUSED with no side effects', async () => {
    const { cash, repos } = setup();
    await cash.execute(USER_ID, cashInput());
    const before = writeCalls(repos);

    const result = await cash.execute(OTHER_USER_ID, cashInput());

    expect(result.isFailure()).toBe(true);
    expect(result.getError().kind).toBe('CONFLICT');
    expect(result.getError().code).toBe(SaleErrorCode.IDEMPOTENCY_KEY_REUSED);
    expect(result.getError().code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(writeCalls(repos)).toEqual(before);
  });

  it.each([
    [
      'different quantity',
      {
        items: [
          { productId: P1, quantity: 3 },
          { productId: P2, quantity: 1 },
        ],
      },
    ],
    ['different product set', { items: [{ productId: P1, quantity: 2 }] }],
    ['different customer', { customerId: CUSTOMER_ID }],
    ['different cash register', { cashRegisterId: OTHER_CASH_ID }],
  ])(
    'same key with a different payload (%s) -> 409 IDEMPOTENCY_KEY_REUSED',
    async (_label, overrides) => {
      const { cash, repos } = setup();
      await cash.execute(USER_ID, cashInput());
      const before = writeCalls(repos);

      const result = await cash.execute(USER_ID, cashInput(overrides));

      expect(result.isFailure()).toBe(true);
      expect(result.getError().code).toBe('IDEMPOTENCY_KEY_REUSED');
      expect(writeCalls(repos)).toEqual(before);
    },
  );

  it('same key with a different payment type (cash key reused for installments) -> 409', async () => {
    const { cash, installments } = setup();
    await cash.execute(USER_ID, cashInput({ customerId: CUSTOMER_ID }));

    const result = await installments.execute(USER_ID, {
      cashRegisterId: CASH_ID,
      customerId: CUSTOMER_ID,
      items: [
        { productId: P2, quantity: 1 },
        { productId: P1, quantity: 2 },
      ],
      idempotencyKey: KEY,
    });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().code).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('installments replay returns the stored sale', async () => {
    const { installments, repos } = setup();
    const input = {
      cashRegisterId: CASH_ID,
      customerId: CUSTOMER_ID,
      items: [{ productId: P1, quantity: 1 }],
      initialPayment: { amount: 30_000, method: PaymentMethodEnum.TRANSFER },
      idempotencyKey: KEY,
    };
    const first = await installments.execute(USER_ID, input);

    const replay = await installments.execute(USER_ID, input);

    expect(replay.isSuccess()).toBe(true);
    expect(replay.getValue()).toEqual(first.getValue());
    expect(replay.getValue().paymentType).toBe(PaymentTypeEnum.INSTALLMENTS);
    expect(repos.saleRepository.register).toHaveBeenCalledTimes(1);
  });

  it('race: the unique key loses (P2002) -> re-reads and returns the winner sale, rolling back its own writes', async () => {
    const { cash, holder, repos, logger } = setup();
    // A concurrent request with the same key commits first: our INSERT hits
    // the unique index on idempotency_key.
    repos.saleRepository.register.mockImplementationOnce(
      async (sale: Sale, details: SaleDetailDraft[], payments) => {
        holder.committedByOthers.push({
          sale: persistSale(WINNER_SALE_ID, sale),
          details,
          payments,
          idempotencyKey: KEY,
        });
        return Result.fail(
          RepositoryError.duplicate('El registro ya existe', {
            meta: { entity: 'Sale', field: 'idempotency_key' },
          }),
        );
      },
    );

    const result = await cash.execute(USER_ID, cashInput());

    expect(result.isSuccess()).toBe(true);
    expect(result.getValue().id).toBe(WINNER_SALE_ID);
    expect(result.getValue().total).toBe(250_000);
    // Our stock decrements were rolled back; no sale of our own was stored.
    expect(holder.db.stock).toEqual({ [P1]: 10, [P2]: 5 });
    expect(holder.db.sales).toHaveLength(0);
    expect(
      logger.entries.filter(
        (entry) => entry.event === 'sale.idempotent_replay',
      ),
    ).toHaveLength(1);
  });

  it('race lost with a business error (winner took the last stock) -> returns the winner sale', async () => {
    const { cash, holder, repos } = setup();
    repos.productRepository.decreaseStock.mockImplementationOnce(async () => {
      holder.committedByOthers.push({
        sale: persistSale(
          WINNER_SALE_ID,
          Sale.create({
            cashRegisterId: CASH_ID,
            userId: USER_ID,
            customerId: null,
            paymentType: PaymentTypeEnum.CASH,
            total: 250_000,
            pendingBalance: 0,
            status: SaleStatusEnum.PAID,
          }).getValue(),
        ),
        details: [
          {
            productId: P1,
            description: 'Proteina',
            quantity: 2,
            unitPrice: 100_000,
            subtotal: 200_000,
          },
          {
            productId: P2,
            description: 'Creatina',
            quantity: 1,
            unitPrice: 50_000,
            subtotal: 50_000,
          },
        ],
        payments: [
          {
            cashRegisterId: CASH_ID,
            userId: USER_ID,
            amount: 250_000,
            method: PaymentMethodEnum.CASH,
          },
        ],
        idempotencyKey: KEY,
      });
      return Result.fail(RepositoryError.insufficientStock());
    });

    const result = await cash.execute(USER_ID, cashInput());

    expect(result.isSuccess()).toBe(true);
    expect(result.getValue().id).toBe(WINNER_SALE_ID);
  });

  it('failure with a key and no sale stored under it -> original error is returned', async () => {
    const { cash, holder } = setup();
    holder.db.cashOpen = false;

    const result = await cash.execute(USER_ID, cashInput());

    expect(result.isFailure()).toBe(true);
    expect(result.getError().code).toBe(SaleErrorCode.CASH_REGISTER_NOT_OPEN);
  });
});

describe('Sale idempotency: the payment part of the payload is compared', () => {
  const installmentsInput = (overrides: Record<string, unknown> = {}) => ({
    cashRegisterId: CASH_ID,
    customerId: CUSTOMER_ID,
    items: [{ productId: P1, quantity: 1 }],
    initialPayment: { amount: 30_000, method: PaymentMethodEnum.TRANSFER },
    idempotencyKey: KEY,
    ...overrides,
  });

  it('cash retry with a different payment method -> 409 IDEMPOTENCY_KEY_REUSED', async () => {
    const { cash, repos } = setup();
    await cash.execute(USER_ID, cashInput());
    const before = writeCalls(repos);

    const result = await cash.execute(
      USER_ID,
      cashInput({ paymentMethod: PaymentMethodEnum.TRANSFER }),
    );

    expect(result.isFailure()).toBe(true);
    expect(result.getError().code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(writeCalls(repos)).toEqual(before);
  });

  it.each([
    [
      'different initial amount',
      {
        initialPayment: { amount: 50_000, method: PaymentMethodEnum.TRANSFER },
      },
    ],
    [
      'different initial method',
      { initialPayment: { amount: 30_000, method: PaymentMethodEnum.CASH } },
    ],
    ['initial payment absent on retry', { initialPayment: undefined }],
  ])(
    'installments retry with %s -> 409 IDEMPOTENCY_KEY_REUSED',
    async (_label, overrides) => {
      const { installments, repos } = setup();
      await installments.execute(USER_ID, installmentsInput());
      const before = writeCalls(repos);

      const result = await installments.execute(
        USER_ID,
        installmentsInput(overrides),
      );

      expect(result.isFailure()).toBe(true);
      expect(result.getError().code).toBe('IDEMPOTENCY_KEY_REUSED');
      expect(writeCalls(repos)).toEqual(before);
    },
  );

  it('installments: initial payment present on retry but absent originally -> 409', async () => {
    const { installments } = setup();
    await installments.execute(
      USER_ID,
      installmentsInput({ initialPayment: undefined }),
    );

    const result = await installments.execute(USER_ID, installmentsInput());

    expect(result.isFailure()).toBe(true);
    expect(result.getError().code).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('installments without initial payment: identical retry still replays', async () => {
    const { installments, repos } = setup();
    const input = installmentsInput({ initialPayment: undefined });
    const first = await installments.execute(USER_ID, input);

    const replay = await installments.execute(USER_ID, input);

    expect(replay.isSuccess()).toBe(true);
    expect(replay.getValue()).toEqual(first.getValue());
    expect(repos.saleRepository.register).toHaveBeenCalledTimes(1);
  });

  it('race fallback: the winner used another payment method -> 409, not the winner sale', async () => {
    const { cash, holder, repos } = setup();
    repos.saleRepository.register.mockImplementationOnce(
      async (sale: Sale, details: SaleDetailDraft[], payments) => {
        holder.committedByOthers.push({
          sale: persistSale(WINNER_SALE_ID, sale),
          details,
          payments: payments.map((payment: SalePaymentDraft) => ({
            ...payment,
            method: PaymentMethodEnum.CASH,
          })),
          idempotencyKey: KEY,
        });
        return Result.fail(RepositoryError.duplicate());
      },
    );

    const result = await cash.execute(
      USER_ID,
      cashInput({ paymentMethod: PaymentMethodEnum.TRANSFER }),
    );

    expect(result.isFailure()).toBe(true);
    expect(result.getError().code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(holder.db.sales).toHaveLength(0);
  });
});
