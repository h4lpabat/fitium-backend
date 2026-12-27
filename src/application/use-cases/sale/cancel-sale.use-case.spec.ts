import { AuthErrorCode } from 'src/application/errors/error-codes';
import { SaleErrorCode } from 'src/application/errors/sale-error-codes';
import { FakeAppLogger } from 'src/application/shared/testing/fake-app-logger';
import {
  UnitOfWork,
  UnitOfWorkRepositories,
} from 'src/application/shared/unit-of-work';
import {
  InventoryMovement,
  InventoryMovementTypeEnum,
} from 'src/domain/entities/inventory-movement.entity';
import { Membership } from 'src/domain/entities/membership.entity';
import { Payment } from 'src/domain/entities/payment.entity';
import { SaleItem } from 'src/domain/entities/sale-item.entity';
import {
  PaymentMethodEnum,
  PaymentTypeEnum,
  Sale,
  SaleStatusEnum,
} from 'src/domain/entities/sale.entity';
import { MembershipStatusEnum } from 'src/domain/enums/membership-status.enum';
import { RepositoryError } from 'src/domain/errors/repository.error';
import { Result } from 'src/shared/result';
import { CancelSaleUseCase } from './cancel-sale.use-case';

const SELLER_ID = '22222222-2222-4222-8222-222222222222';
const CANCELLER_ID = '23333333-2222-4222-8222-222222222222';
const SALE_CASH_ID = '44444444-4444-4444-8444-444444444444';
const CUSTOMER_ID = '66666666-6666-4666-8666-666666666666';
const SALE_ID = '77777777-7777-4777-8777-777777777777';
const MISSING_SALE_ID = '99999999-9999-4999-8999-999999999999';
const PLAN_ID = '44444444-4444-4444-8444-444444444441';
/** Ids deliberadamente desordenados respecto al orden de las líneas. */
const PRODUCT_B = 'bbbbbbbb-1111-4111-8111-111111111111';
const PRODUCT_A = 'aaaaaaaa-1111-4111-8111-111111111111';
const MEMBERSHIP_ACTIVE = '99999999-9999-4999-8999-999999999992';
const MEMBERSHIP_EXPIRED = '99999999-9999-4999-8999-999999999993';
const MEMBERSHIP_LATER = '99999999-9999-4999-8999-999999999994';
const LATER_SALE_ID = '78888888-7777-4777-8777-777777777777';
const PAYMENT_ID = '99999999-9999-4999-8999-999999999991';
/** 2026-11-14 10:00 en Bogotá. */
const NOW = new Date('2026-11-14T15:00:00.000Z');
const TODAY = new Date('2026-11-14T00:00:00.000Z');
const REASON = 'Cliente desistió de la compra';

const ok = <T>(value: T) => Result.ok<T, RepositoryError>(value);

interface Db {
  userExists: boolean;
  userActive: boolean;
  /** La caja de la venta sigue abierta. */
  registerOpen: boolean;
  sales: Record<string, Sale>;
  items: SaleItem[];
  products: Record<string, { stock: number; isActive: boolean }>;
  movements: InventoryMovement[];
  memberships: Membership[];
  payments: Payment[];
}

function makeSale(
  overrides: Partial<Parameters<typeof Sale.fromPersistence>[0]> = {},
): Sale {
  return Sale.fromPersistence({
    id: SALE_ID,
    saleNumber: 45,
    cashRegisterId: SALE_CASH_ID,
    userId: SELLER_ID,
    customerId: CUSTOMER_ID,
    paymentType: PaymentTypeEnum.CASH,
    total: 150_000,
    pendingBalance: 0,
    status: SaleStatusEnum.PAID,
    createdAt: NOW,
    updatedAt: NOW,
    cancelledAt: null,
    cancelledById: null,
    cancellationReason: null,
    ...overrides,
  });
}

function item(
  id: string,
  line: {
    productId?: string;
    planId?: string;
    quantity: number;
    unitPrice: number;
  },
  saleId: string = SALE_ID,
): SaleItem {
  return SaleItem.fromPersistence({
    id,
    saleId,
    productId: line.productId ?? null,
    planId: line.planId ?? null,
    description: line.planId ? 'Mensual' : 'Producto',
    quantity: line.quantity,
    unitPrice: line.unitPrice,
    subtotal: line.quantity * line.unitPrice,
    createdAt: NOW,
    updatedAt: NOW,
  }).getValue();
}

function membership(
  id: string,
  status: MembershipStatusEnum,
  endDate: string,
  saleId: string = SALE_ID,
  startDate: string = '2026-11-01T00:00:00.000Z',
): Membership {
  return Membership.fromPersistence({
    id,
    customerId: CUSTOMER_ID,
    planId: PLAN_ID,
    saleId,
    startDate: new Date(startDate),
    endDate: new Date(endDate),
    status,
    createdAt: NOW,
    updatedAt: NOW,
  });
}

/** Venta de contado: producto B (2 u.), producto A (1 u.) y un plan. */
function makeDb(): Db {
  return {
    userExists: true,
    userActive: true,
    registerOpen: true,
    sales: { [SALE_ID]: makeSale() },
    items: [
      item('33333333-3333-4333-8333-333333333331', {
        productId: PRODUCT_B,
        quantity: 2,
        unitPrice: 10_000,
      }),
      item('33333333-3333-4333-8333-333333333332', {
        productId: PRODUCT_A,
        quantity: 1,
        unitPrice: 50_000,
      }),
      item('33333333-3333-4333-8333-333333333333', {
        planId: PLAN_ID,
        quantity: 1,
        unitPrice: 80_000,
      }),
    ],
    products: {
      [PRODUCT_A]: { stock: 5, isActive: true },
      [PRODUCT_B]: { stock: 0, isActive: true },
    },
    movements: [],
    memberships: [
      membership(
        MEMBERSHIP_ACTIVE,
        MembershipStatusEnum.ACTIVE,
        '2026-12-01T00:00:00.000Z',
      ),
    ],
    payments: [
      Payment.fromPersistence({
        id: PAYMENT_ID,
        saleId: SALE_ID,
        cashRegisterId: SALE_CASH_ID,
        userId: SELLER_ID,
        amount: 150_000,
        method: PaymentMethodEnum.CASH,
        createdAt: NOW,
        updatedAt: NOW,
      }),
    ],
  };
}

function cloneDb(db: Db): Db {
  return {
    ...db,
    sales: { ...db.sales },
    items: [...db.items],
    products: Object.fromEntries(
      Object.entries(db.products).map(([k, v]) => [k, { ...v }]),
    ),
    movements: [...db.movements],
    memberships: [...db.memberships],
    payments: [...db.payments],
  };
}

function makeRepos(holder: { db: Db; failMovementAt?: number }) {
  return {
    userRepository: {
      findById: jest.fn(async () =>
        ok(
          holder.db.userExists
            ? ({
                id: CANCELLER_ID,
                name: 'Ana Pérez',
                isActive: holder.db.userActive,
              } as never)
            : null,
        ),
      ),
    },
    cashRegisterRepository: {
      findById: jest.fn(async () => ok({ registerNumber: 12 } as never)),
      lockOpenForSale: jest.fn(async (id: string) =>
        ok(holder.db.registerOpen && id === SALE_CASH_ID),
      ),
    },
    paymentRepository: {
      lockSaleForPayment: jest.fn(async (saleId: string) =>
        ok(holder.db.sales[saleId] !== undefined),
      ),
      findBySaleId: jest.fn(async (saleId: string) =>
        ok(holder.db.payments.filter((p) => p.saleId === saleId)),
      ),
      create: jest.fn(),
    },
    saleRepository: {
      findById: jest.fn(async (saleId: string) =>
        ok(holder.db.sales[saleId] ?? null),
      ),
      update: jest.fn(async (sale: Sale) => {
        holder.db.sales[sale.id as string] = sale;
        return ok(sale);
      }),
    },
    saleItemRepository: {
      findBySaleId: jest.fn(async (saleId: string) =>
        ok(holder.db.items.filter((i) => i.saleId === saleId)),
      ),
    },
    productRepository: {
      findById: jest.fn(),
      increaseStock: jest.fn(async (productId: string, quantity: number) => {
        holder.db.products[productId].stock += quantity;
        return ok(undefined);
      }),
      decreaseStock: jest.fn(),
    },
    inventoryMovementRepository: {
      create: jest.fn(async (movement: InventoryMovement) => {
        if (holder.failMovementAt === holder.db.movements.length) {
          return Result.fail<InventoryMovement, RepositoryError>(
            RepositoryError.unknown('fallo simulado'),
          );
        }
        holder.db.movements.push(movement);
        return ok(movement);
      }),
    },
    membershipRepository: {
      lockCustomer: jest.fn(async () => ok(true)),
      cancelActiveBySaleId: jest.fn(async (saleId: string, today: Date) => {
        let count = 0;
        holder.db.memberships = holder.db.memberships.map((m) => {
          if (
            m.saleId === saleId &&
            m.status === MembershipStatusEnum.ACTIVE &&
            m.endDate.getTime() > today.getTime()
          ) {
            count += 1;
            return m.cancel().getValue();
          }
          return m;
        });
        return ok(count);
      }),
      findAll: jest.fn(async (filters: { saleId?: string }) =>
        ok(holder.db.memberships.filter((m) => m.saleId === filters.saleId)),
      ),
      findLaterChained: jest.fn(
        async (params: {
          customerId: string;
          fromDate: Date;
          excludeSaleId: string;
        }) => {
          const later = holder.db.memberships
            .filter(
              (m) =>
                m.customerId === params.customerId &&
                m.status === MembershipStatusEnum.ACTIVE &&
                m.saleId !== params.excludeSaleId &&
                holder.db.sales[m.saleId]?.status !==
                  SaleStatusEnum.CANCELLED &&
                m.startDate.getTime() >= params.fromDate.getTime(),
            )
            .sort((a, b) => a.startDate.getTime() - b.startDate.getTime())[0];
          return ok(
            later === undefined
              ? null
              : { membershipId: later.id as string, saleId: later.saleId },
          );
        },
      ),
    },
  };
}

class RollbackUnitOfWork extends UnitOfWork {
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
      this.holder.db = snapshot;
      return Result.fail(error as Error);
    }
  }
}

function setup(mutate?: (db: Db) => void, failMovementAt?: number) {
  const holder: { db: Db; failMovementAt?: number } = {
    db: makeDb(),
    failMovementAt,
  };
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
    logger,
    useCase: new CancelSaleUseCase(uow, logger, () => NOW),
  };
}

function expectNoWrites(repos: ReturnType<typeof makeRepos>) {
  expect(repos.productRepository.increaseStock).not.toHaveBeenCalled();
  expect(repos.inventoryMovementRepository.create).not.toHaveBeenCalled();
  expect(
    repos.membershipRepository.cancelActiveBySaleId,
  ).not.toHaveBeenCalled();
  expect(repos.saleRepository.update).not.toHaveBeenCalled();
}

describe('CancelSaleUseCase', () => {
  it('anula la venta: estado, datos de anulación, stock, movimientos CANCELLATION y membresías', async () => {
    const { holder, useCase } = setup();

    const result = await useCase.execute(CANCELLER_ID, SALE_ID, {
      reason: `  ${REASON}  `,
    });

    expect(result.isSuccess()).toBe(true);
    const sale = holder.db.sales[SALE_ID];
    expect(sale.status).toBe(SaleStatusEnum.CANCELLED);
    expect(sale.cancelledById).toBe(CANCELLER_ID);
    expect(sale.cancellationReason).toBe(REASON);
    expect(sale.cancelledAt).toEqual(NOW);
    // Vendedor original intacto.
    expect(sale.userId).toBe(SELLER_ID);

    expect(holder.db.products[PRODUCT_A].stock).toBe(6);
    expect(holder.db.products[PRODUCT_B].stock).toBe(2);

    expect(
      holder.db.movements.map((m) => ({
        productId: m.productId,
        userId: m.userId,
        saleId: m.saleId,
        type: m.type,
        quantity: m.quantity,
      })),
    ).toEqual([
      {
        productId: PRODUCT_A,
        userId: CANCELLER_ID,
        saleId: SALE_ID,
        type: InventoryMovementTypeEnum.CANCELLATION,
        quantity: 1,
      },
      {
        productId: PRODUCT_B,
        userId: CANCELLER_ID,
        saleId: SALE_ID,
        type: InventoryMovementTypeEnum.CANCELLATION,
        quantity: 2,
      },
    ]);

    expect(holder.db.memberships[0].status).toBe(
      MembershipStatusEnum.CANCELLED,
    );
    // Los pagos se conservan como historial.
    expect(holder.db.payments).toHaveLength(1);
  });

  it('devuelve la forma de GET /sales/:id con líneas, pagos y membresías anuladas', async () => {
    const { useCase } = setup();

    const output = (
      await useCase.execute(CANCELLER_ID, SALE_ID, { reason: REASON })
    ).getValue();

    expect(output).toMatchObject({
      id: SALE_ID,
      cashRegisterId: SALE_CASH_ID,
      userId: SELLER_ID,
      status: SaleStatusEnum.CANCELLED,
      cancelledById: CANCELLER_ID,
      cancellationReason: REASON,
      cancelledAt: NOW,
    });
    expect(output.items).toHaveLength(3);
    expect(output.items.map((i) => i.productId ?? i.planId)).toEqual([
      PRODUCT_B,
      PRODUCT_A,
      PLAN_ID,
    ]);
    expect(output.payments).toHaveLength(1);
    expect(output.memberships).toEqual([
      expect.objectContaining({
        id: MEMBERSHIP_ACTIVE,
        status: MembershipStatusEnum.CANCELLED,
        isCurrent: false,
      }),
    ]);
  });

  it('orden de bloqueos y escrituras: venta sin bloqueo -> caja FOR SHARE -> venta FOR UPDATE -> relectura -> cliente -> stock por productId -> movimientos -> membresías -> venta', async () => {
    const { repos, useCase } = setup();

    await useCase.execute(CANCELLER_ID, SALE_ID, { reason: REASON });

    const order = (fn: jest.Mock, call = 0) =>
      fn.mock.invocationCallOrder[call];
    const firstRead = order(repos.saleRepository.findById, 0);
    const cashLock = order(repos.cashRegisterRepository.lockOpenForSale);
    const saleLock = order(repos.paymentRepository.lockSaleForPayment);
    const reRead = order(repos.saleRepository.findById, 1);
    const customerLock = order(repos.membershipRepository.lockCustomer);
    const stockA = order(repos.productRepository.increaseStock, 0);
    const stockB = order(repos.productRepository.increaseStock, 1);
    const movement = order(repos.inventoryMovementRepository.create, 0);
    const memberships = order(repos.membershipRepository.cancelActiveBySaleId);
    const update = order(repos.saleRepository.update);

    expect(repos.cashRegisterRepository.lockOpenForSale).toHaveBeenCalledWith(
      SALE_CASH_ID,
    );
    expect(repos.membershipRepository.lockCustomer).toHaveBeenCalledWith(
      CUSTOMER_ID,
    );
    expect(repos.productRepository.increaseStock.mock.calls).toEqual([
      [PRODUCT_A, 1],
      [PRODUCT_B, 2],
    ]);
    expect(
      [
        firstRead,
        cashLock,
        saleLock,
        reRead,
        customerLock,
        stockA,
        stockB,
        movement,
        memberships,
        update,
      ].every((value, i, all) => i === 0 || all[i - 1] < value),
    ).toBe(true);
    expect(
      repos.membershipRepository.cancelActiveBySaleId,
    ).toHaveBeenCalledWith(SALE_ID, TODAY);
  });

  it('caja de la venta cerrada -> 409 SALE_CASH_REGISTER_CLOSED sin bloquear la venta ni escribir', async () => {
    const { holder, repos, useCase } = setup((db) => {
      db.registerOpen = false;
    });

    const result = await useCase.execute(CANCELLER_ID, SALE_ID, {
      reason: REASON,
    });

    expect(result.getError().kind).toBe('CONFLICT');
    expect(result.getError().code).toBe(SaleErrorCode.CASH_REGISTER_CLOSED);
    expect(repos.paymentRepository.lockSaleForPayment).not.toHaveBeenCalled();
    expectNoWrites(repos);
    expect(holder.db.sales[SALE_ID].status).toBe(SaleStatusEnum.PAID);
  });

  it('venta ya anulada -> 409 SALE_ALREADY_CANCELLED sin bloquear la caja', async () => {
    const { repos, useCase } = setup((db) => {
      db.sales[SALE_ID] = makeSale({
        status: SaleStatusEnum.CANCELLED,
        cancelledAt: NOW,
        cancelledById: SELLER_ID,
        cancellationReason: 'Error de digitación',
      });
    });

    const result = await useCase.execute(CANCELLER_ID, SALE_ID, {
      reason: REASON,
    });

    expect(result.getError().kind).toBe('CONFLICT');
    expect(result.getError().code).toBe(SaleErrorCode.ALREADY_CANCELLED);
    expect(repos.cashRegisterRepository.lockOpenForSale).not.toHaveBeenCalled();
    expectNoWrites(repos);
  });

  it('anulada por otra transacción mientras esperaba el bloqueo -> 409 SALE_ALREADY_CANCELLED sin escribir', async () => {
    const { holder, repos, useCase } = setup();
    repos.paymentRepository.lockSaleForPayment.mockImplementationOnce(
      async () => {
        holder.db.sales[SALE_ID] = makeSale({
          status: SaleStatusEnum.CANCELLED,
          cancelledAt: NOW,
          cancelledById: SELLER_ID,
          cancellationReason: 'Anulada en paralelo',
        });
        return ok(true);
      },
    );

    const result = await useCase.execute(CANCELLER_ID, SALE_ID, {
      reason: REASON,
    });

    expect(result.getError().code).toBe(SaleErrorCode.ALREADY_CANCELLED);
    expectNoWrites(repos);
    expect(holder.db.products[PRODUCT_A].stock).toBe(5);
  });

  it('venta inexistente -> 404 SALE_NOT_FOUND', async () => {
    const { repos, useCase } = setup();

    const result = await useCase.execute(CANCELLER_ID, MISSING_SALE_ID, {
      reason: REASON,
    });

    expect(result.getError().kind).toBe('NOT_FOUND');
    expect(result.getError().code).toBe(SaleErrorCode.NOT_FOUND);
    expect(repos.cashRegisterRepository.lockOpenForSale).not.toHaveBeenCalled();
    expectNoWrites(repos);
  });

  it('usuario inactivo -> 403 INACTIVE_ACCOUNT (igual que en abonos); inexistente -> 404 SALE_USER_NOT_FOUND', async () => {
    const inactive = setup((db) => {
      db.userActive = false;
    });
    const inactiveResult = await inactive.useCase.execute(
      CANCELLER_ID,
      SALE_ID,
      {
        reason: REASON,
      },
    );
    expect(inactiveResult.getError().kind).toBe('FORBIDDEN');
    expect(inactiveResult.getError().code).toBe(AuthErrorCode.INACTIVE_ACCOUNT);
    expectNoWrites(inactive.repos);

    const missing = setup((db) => {
      db.userExists = false;
    });
    const missingResult = await missing.useCase.execute(CANCELLER_ID, SALE_ID, {
      reason: REASON,
    });
    expect(missingResult.getError().kind).toBe('NOT_FOUND');
    expect(missingResult.getError().code).toBe(SaleErrorCode.USER_NOT_FOUND);
  });

  it('motivo inválido (corto, vacío, largo, no texto) -> VALIDATION SALE_INVALID_CANCELLATION_REASON antes de bloquear', async () => {
    for (const reason of [
      'ab',
      '   ',
      'x'.repeat(256),
      42 as unknown as string,
    ]) {
      const { repos, useCase } = setup();

      const result = await useCase.execute(CANCELLER_ID, SALE_ID, { reason });

      expect(result.getError().kind).toBe('VALIDATION');
      expect(result.getError().code).toBe(
        SaleErrorCode.INVALID_CANCELLATION_REASON,
      );
      expect(
        repos.cashRegisterRepository.lockOpenForSale,
      ).not.toHaveBeenCalled();
      expectNoWrites(repos);
    }
  });

  it('venta a plazos PENDING: se anula conservando saldo pendiente y abonos', async () => {
    const { holder, repos, useCase } = setup((db) => {
      db.sales[SALE_ID] = makeSale({
        paymentType: PaymentTypeEnum.INSTALLMENTS,
        pendingBalance: 100_000,
        status: SaleStatusEnum.PENDING,
      });
    });

    const result = await useCase.execute(CANCELLER_ID, SALE_ID, {
      reason: REASON,
    });

    expect(result.isSuccess()).toBe(true);
    const sale = holder.db.sales[SALE_ID];
    expect(sale.status).toBe(SaleStatusEnum.CANCELLED);
    expect(sale.pendingBalance).toBe(100_000);
    expect(result.getValue().pendingBalance).toBe(100_000);
    expect(holder.db.payments).toHaveLength(1);
    expect(repos.paymentRepository.create).not.toHaveBeenCalled();
  });

  it('producto inactivo también recupera su stock', async () => {
    const { holder, repos, useCase } = setup((db) => {
      db.products[PRODUCT_A].isActive = false;
    });

    const result = await useCase.execute(CANCELLER_ID, SALE_ID, {
      reason: REASON,
    });

    expect(result.isSuccess()).toBe(true);
    expect(holder.db.products[PRODUCT_A].stock).toBe(6);
    // No se consulta el producto: la devolución no depende de que esté activo.
    expect(repos.productRepository.findById).not.toHaveBeenCalled();
  });

  it('venta solo de plan: no toca stock ni crea movimientos, pero anula la membresía', async () => {
    const { holder, repos, useCase } = setup((db) => {
      db.items = db.items.filter((i) => i.planId !== null);
    });

    const result = await useCase.execute(CANCELLER_ID, SALE_ID, {
      reason: REASON,
    });

    expect(result.isSuccess()).toBe(true);
    expect(repos.productRepository.increaseStock).not.toHaveBeenCalled();
    expect(repos.inventoryMovementRepository.create).not.toHaveBeenCalled();
    expect(repos.membershipRepository.lockCustomer).toHaveBeenCalledTimes(1);
    expect(holder.db.memberships[0].status).toBe(
      MembershipStatusEnum.CANCELLED,
    );
  });

  it('venta solo de productos: no bloquea al cliente', async () => {
    const { repos, useCase } = setup((db) => {
      db.items = db.items.filter((i) => i.productId !== null);
      db.memberships = [];
    });

    const result = await useCase.execute(CANCELLER_ID, SALE_ID, {
      reason: REASON,
    });

    expect(result.isSuccess()).toBe(true);
    expect(repos.membershipRepository.lockCustomer).not.toHaveBeenCalled();
    expect(repos.productRepository.increaseStock).toHaveBeenCalledTimes(2);
  });

  it('membresía ya EXPIRED de la venta se queda EXPIRED', async () => {
    const { holder, useCase } = setup((db) => {
      db.memberships = [
        membership(
          MEMBERSHIP_EXPIRED,
          MembershipStatusEnum.EXPIRED,
          '2026-11-10T00:00:00.000Z',
        ),
      ];
    });

    const result = await useCase.execute(CANCELLER_ID, SALE_ID, {
      reason: REASON,
    });

    expect(result.isSuccess()).toBe(true);
    expect(holder.db.memberships[0].status).toBe(MembershipStatusEnum.EXPIRED);
    expect(result.getValue().memberships[0].status).toBe(
      MembershipStatusEnum.EXPIRED,
    );
  });

  it('fallo en el segundo movimiento -> error y rollback completo (stock, venta, membresías)', async () => {
    const { holder, repos, useCase } = setup(undefined, 1);

    const result = await useCase.execute(CANCELLER_ID, SALE_ID, {
      reason: REASON,
    });

    expect(result.isFailure()).toBe(true);
    // Hubo escrituras (stock + primer movimiento) antes del fallo...
    expect(repos.productRepository.increaseStock).toHaveBeenCalledTimes(2);
    expect(repos.inventoryMovementRepository.create).toHaveBeenCalledTimes(2);
    expect(repos.saleRepository.update).not.toHaveBeenCalled();
    // ...y el rollback las deshizo todas.
    expect(holder.db.products[PRODUCT_A].stock).toBe(5);
    expect(holder.db.products[PRODUCT_B].stock).toBe(0);
    expect(holder.db.movements).toHaveLength(0);
    expect(holder.db.sales[SALE_ID].status).toBe(SaleStatusEnum.PAID);
    expect(holder.db.memberships[0].status).toBe(MembershipStatusEnum.ACTIVE);
  });

  describe('plan posterior encadenado de otra venta (I1)', () => {
    /**
     * S1 (SALE_ID) creó M1 [11-01, 12-01). S2 (LATER_SALE_ID) renovó después
     * y creó M2 [12-01, 01-01), encadenada a M1. Anular S1 dejaría al cliente
     * sin cobertura hasta el 12-01 aunque pagó S2.
     */
    function withLaterSale(db: Db, laterStatus = SaleStatusEnum.PAID) {
      db.sales[LATER_SALE_ID] = makeSale({
        id: LATER_SALE_ID,
        status: laterStatus,
        ...(laterStatus === SaleStatusEnum.CANCELLED
          ? {
              cancelledAt: NOW,
              cancelledById: SELLER_ID,
              cancellationReason: 'Anulada antes',
            }
          : {}),
      });
      db.items.push(
        item(
          '33333333-3333-4333-8333-333333333334',
          { planId: PLAN_ID, quantity: 1, unitPrice: 80_000 },
          LATER_SALE_ID,
        ),
      );
      db.memberships.push(
        membership(
          MEMBERSHIP_LATER,
          laterStatus === SaleStatusEnum.CANCELLED
            ? MembershipStatusEnum.CANCELLED
            : MembershipStatusEnum.ACTIVE,
          '2027-01-01T00:00:00.000Z',
          LATER_SALE_ID,
          '2026-12-01T00:00:00.000Z',
        ),
      );
    }

    it('rechaza con 409 SALE_HAS_LATER_MEMBERSHIP (con la venta posterior) sin escribir nada', async () => {
      const { holder, repos, useCase } = setup((db) => withLaterSale(db));

      const result = await useCase.execute(CANCELLER_ID, SALE_ID, {
        reason: REASON,
      });

      expect(result.isFailure()).toBe(true);
      const error = result.getError();
      expect(error.kind).toBe('CONFLICT');
      expect(error.code).toBe('SALE_HAS_LATER_MEMBERSHIP');
      expect(error.message).toBe(
        'El cliente tiene un plan posterior comprado después de este. Anula primero esa venta.',
      );
      expect(error.details).toMatchObject({
        saleId: SALE_ID,
        laterSaleId: LATER_SALE_ID,
      });
      expectNoWrites(repos);
      expect(holder.db.sales[SALE_ID].status).toBe(SaleStatusEnum.PAID);
      expect(holder.db.memberships[0].status).toBe(MembershipStatusEnum.ACTIVE);
    });

    it('la comprobación va DESPUÉS del bloqueo del cliente y antes de cualquier escritura', async () => {
      const { repos, useCase } = setup((db) => withLaterSale(db));

      await useCase.execute(CANCELLER_ID, SALE_ID, { reason: REASON });

      expect(repos.membershipRepository.findLaterChained).toHaveBeenCalledWith({
        customerId: CUSTOMER_ID,
        fromDate: new Date('2026-12-01T00:00:00.000Z'),
        excludeSaleId: SALE_ID,
      });
      expect(
        repos.membershipRepository.lockCustomer.mock.invocationCallOrder[0],
      ).toBeLessThan(
        repos.membershipRepository.findLaterChained.mock.invocationCallOrder[0],
      );
    });

    it('permite anular si la venta posterior ya está anulada', async () => {
      const { holder, useCase } = setup((db) =>
        withLaterSale(db, SaleStatusEnum.CANCELLED),
      );

      const result = await useCase.execute(CANCELLER_ID, SALE_ID, {
        reason: REASON,
      });

      expect(result.isSuccess()).toBe(true);
      expect(holder.db.sales[SALE_ID].status).toBe(SaleStatusEnum.CANCELLED);
    });

    it('secuencia: anular primero la venta posterior y luego la anterior funciona', async () => {
      const { holder, useCase } = setup((db) => withLaterSale(db));

      const first = await useCase.execute(CANCELLER_ID, SALE_ID, {
        reason: REASON,
      });
      expect(first.getError().code).toBe('SALE_HAS_LATER_MEMBERSHIP');

      const later = await useCase.execute(CANCELLER_ID, LATER_SALE_ID, {
        reason: REASON,
      });
      expect(later.isSuccess()).toBe(true);

      const again = await useCase.execute(CANCELLER_ID, SALE_ID, {
        reason: REASON,
      });
      expect(again.isSuccess()).toBe(true);
      expect(holder.db.sales[SALE_ID].status).toBe(SaleStatusEnum.CANCELLED);
      expect(holder.db.memberships.map((m) => [m.id, m.status])).toEqual([
        [MEMBERSHIP_ACTIVE, MembershipStatusEnum.CANCELLED],
        [MEMBERSHIP_LATER, MembershipStatusEnum.CANCELLED],
      ]);
    });

    it('si la membresía de esta venta ya venció, no se comprueba nada (no deja hueco)', async () => {
      const { repos, useCase } = setup((db) => {
        db.memberships = [
          membership(
            MEMBERSHIP_EXPIRED,
            MembershipStatusEnum.EXPIRED,
            '2026-11-10T00:00:00.000Z',
          ),
        ];
        withLaterSale(db);
      });

      const result = await useCase.execute(CANCELLER_ID, SALE_ID, {
        reason: REASON,
      });

      expect(result.isSuccess()).toBe(true);
      expect(
        repos.membershipRepository.findLaterChained,
      ).not.toHaveBeenCalled();
    });

    it('si la membresía ACTIVE de esta venta termina HOY (endDate == hoy Bogotá), no se comprueba nada y se anula', async () => {
      const { holder, repos, useCase } = setup((db) => {
        withLaterSale(db);
        db.memberships[0] = membership(
          MEMBERSHIP_ACTIVE,
          MembershipStatusEnum.ACTIVE,
          TODAY.toISOString(),
        );
      });

      const result = await useCase.execute(CANCELLER_ID, SALE_ID, {
        reason: REASON,
      });

      expect(result.isSuccess()).toBe(true);
      expect(
        repos.membershipRepository.findLaterChained,
      ).not.toHaveBeenCalled();
      expect(holder.db.sales[SALE_ID].status).toBe(SaleStatusEnum.CANCELLED);
    });

    it('venta solo de productos: no se comprueba ningún plan posterior', async () => {
      const { repos, useCase } = setup((db) => {
        withLaterSale(db);
        db.items = db.items.filter(
          (i) => i.saleId === SALE_ID && i.productId !== null,
        );
        db.memberships = db.memberships.filter((m) => m.saleId !== SALE_ID);
      });

      const result = await useCase.execute(CANCELLER_ID, SALE_ID, {
        reason: REASON,
      });

      expect(result.isSuccess()).toBe(true);
      expect(
        repos.membershipRepository.findLaterChained,
      ).not.toHaveBeenCalled();
    });
  });

  it('error inesperado (no ApplicationError) -> 500 SALE_CANCEL_FAILED', async () => {
    const { repos, useCase } = setup();
    repos.saleItemRepository.findBySaleId.mockImplementationOnce(async () => {
      throw new Error('boom');
    });

    const result = await useCase.execute(CANCELLER_ID, SALE_ID, {
      reason: REASON,
    });

    expect(repos.saleItemRepository.findBySaleId).toHaveBeenCalledTimes(1);
    expect(result.getError().kind).toBe('INTERNAL');
    expect(result.getError().code).toBe(SaleErrorCode.CANCEL_FAILED);
    expect(result.getError().message).toBe('No se pudo anular la venta');
  });
});

describe('CancelSaleUseCase: logs', () => {
  const alreadyCancelled = (db: Db) => {
    db.sales[SALE_ID] = makeSale({
      status: SaleStatusEnum.CANCELLED,
      cancelledAt: NOW,
      cancelledById: SELLER_ID,
      cancellationReason: 'Error de digitación',
    });
  };

  it('logger roto tras el commit: la operación igual responde éxito (sin 500 ni reintento duplicado)', async () => {
    const { useCase, logger } = setup();
    logger.breakWith(new Error('logger roto'));

    const result = await useCase.execute(CANCELLER_ID, SALE_ID, {
      reason: REASON,
    });

    expect(result.isSuccess()).toBe(true);
    expect(logger.events()).toEqual(['sale.cancelled']);
  });

  it('éxito: un solo sale.cancelled (info) con las claves exactas; el motivo (texto libre) solo como longitud', async () => {
    const { useCase, logger } = setup();

    const result = await useCase.execute(CANCELLER_ID, SALE_ID, {
      reason: `  ${REASON}  `,
    });

    expect(result.isSuccess()).toBe(true);
    expect(logger.events()).toEqual(['sale.cancelled']);
    const entry = logger.find('sale.cancelled');
    expect(entry?.level).toBe('info');
    expect(entry?.data).toEqual({
      saleId: SALE_ID,
      previousStatus: SaleStatusEnum.PAID,
      paymentType: PaymentTypeEnum.CASH,
      total: 150_000,
      reversedAmount: 150_000,
      pendingBalance: 0,
      cashRegisterId: SALE_CASH_ID,
      customerId: CUSTOMER_ID,
      restoredStockLineCount: 2,
      restoredStockUnits: 3,
      cancelledMembershipCount: 1,
      reasonLength: REASON.length,
    });
    expect(JSON.stringify(entry)).not.toContain(REASON);
  });

  it('venta a plazos PENDING: previousStatus PENDING, reversedAmount = abonos y saldo conservado', async () => {
    const { useCase, logger } = setup((db) => {
      db.sales[SALE_ID] = makeSale({
        paymentType: PaymentTypeEnum.INSTALLMENTS,
        total: 250_000,
        pendingBalance: 100_000,
        status: SaleStatusEnum.PENDING,
      });
    });

    await useCase.execute(CANCELLER_ID, SALE_ID, { reason: REASON });

    expect(logger.find('sale.cancelled')?.data).toMatchObject({
      previousStatus: SaleStatusEnum.PENDING,
      paymentType: PaymentTypeEnum.INSTALLMENTS,
      total: 250_000,
      reversedAmount: 150_000,
      pendingBalance: 100_000,
    });
  });

  it('caja de la venta cerrada -> sale.cancel.rejected (warn) con la caja, sin sale.cancelled', async () => {
    const { useCase, logger } = setup((db) => {
      db.registerOpen = false;
    });

    await useCase.execute(CANCELLER_ID, SALE_ID, { reason: REASON });

    expect(logger.events()).toEqual(['sale.cancel.rejected']);
    const entry = logger.find('sale.cancel.rejected');
    expect(entry?.level).toBe('warn');
    expect(entry?.data).toEqual({
      saleId: SALE_ID,
      code: SaleErrorCode.CASH_REGISTER_CLOSED,
      cashRegisterId: SALE_CASH_ID,
    });
  });

  it('venta ya anulada -> sale.cancel.rejected (warn) solo con saleId y código', async () => {
    const { useCase, logger } = setup(alreadyCancelled);

    await useCase.execute(CANCELLER_ID, SALE_ID, { reason: REASON });

    expect(logger.events()).toEqual(['sale.cancel.rejected']);
    const entry = logger.find('sale.cancel.rejected');
    expect(entry?.level).toBe('warn');
    expect(entry?.data).toEqual({
      saleId: SALE_ID,
      code: SaleErrorCode.ALREADY_CANCELLED,
    });
  });

  it('plan posterior encadenado -> sale.cancel.rejected (warn) con la venta y membresía posteriores', async () => {
    const { useCase, logger } = setup((db) => {
      db.sales[LATER_SALE_ID] = makeSale({ id: LATER_SALE_ID });
      db.memberships.push(
        membership(
          MEMBERSHIP_LATER,
          MembershipStatusEnum.ACTIVE,
          '2027-01-01T00:00:00.000Z',
          LATER_SALE_ID,
          '2026-12-01T00:00:00.000Z',
        ),
      );
    });

    const result = await useCase.execute(CANCELLER_ID, SALE_ID, {
      reason: REASON,
    });

    expect(result.getError().code).toBe(SaleErrorCode.HAS_LATER_MEMBERSHIP);
    expect(logger.events()).toEqual(['sale.cancel.rejected']);
    expect(logger.find('sale.cancel.rejected')?.data).toEqual({
      saleId: SALE_ID,
      code: SaleErrorCode.HAS_LATER_MEMBERSHIP,
      laterSaleId: LATER_SALE_ID,
      laterMembershipId: MEMBERSHIP_LATER,
    });
  });

  it('no encontrada, motivo inválido o usuario inactivo: ningún log (el access log ya los muestra)', async () => {
    const missing = setup();
    await missing.useCase.execute(CANCELLER_ID, MISSING_SALE_ID, {
      reason: REASON,
    });
    expect(missing.logger.entries).toEqual([]);

    const badReason = setup();
    await badReason.useCase.execute(CANCELLER_ID, SALE_ID, { reason: 'x' });
    expect(badReason.logger.entries).toEqual([]);

    const inactive = setup((db) => {
      db.userActive = false;
    });
    await inactive.useCase.execute(CANCELLER_ID, SALE_ID, { reason: REASON });
    expect(inactive.logger.entries).toEqual([]);
  });

  it('fallo de repositorio a mitad (rollback): sin sale.cancelled, con sale.cancel.failed (warn) sin el error', async () => {
    const { useCase, logger } = setup(undefined, 1);

    const result = await useCase.execute(CANCELLER_ID, SALE_ID, {
      reason: REASON,
    });

    expect(result.isFailure()).toBe(true);
    expect(logger.events()).toEqual(['sale.cancel.failed']);
    const entry = logger.find('sale.cancel.failed');
    expect(entry?.level).toBe('warn');
    expect(entry?.data).toEqual({ saleId: SALE_ID, code: 'UNKNOWN' });
    expect(entry?.error).toBeUndefined();
  });

  it('excepción inesperada -> sale.cancel.failed con SALE_CANCEL_FAILED', async () => {
    const { repos, useCase, logger } = setup();
    repos.saleItemRepository.findBySaleId.mockImplementationOnce(async () => {
      throw new Error('boom');
    });

    await useCase.execute(CANCELLER_ID, SALE_ID, { reason: REASON });

    expect(logger.events()).toEqual(['sale.cancel.failed']);
    expect(logger.find('sale.cancel.failed')?.data).toEqual({
      saleId: SALE_ID,
      code: SaleErrorCode.CANCEL_FAILED,
    });
  });
});
