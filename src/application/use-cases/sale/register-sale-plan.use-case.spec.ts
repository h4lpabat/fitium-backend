import { AuthErrorCode } from 'src/application/errors/error-codes';
import { SaleErrorCode } from 'src/application/errors/sale-error-codes';
import { FakeAppLogger } from 'src/application/shared/testing/fake-app-logger';
import {
  UnitOfWork,
  UnitOfWorkRepositories,
} from 'src/application/shared/unit-of-work';
import { InventoryMovement } from 'src/domain/entities/inventory-movement.entity';
import { MembershipPlan } from 'src/domain/entities/membership-plan.entity';
import { Membership } from 'src/domain/entities/membership.entity';
import { Product } from 'src/domain/entities/product.entity';
import {
  PaymentTypeEnum,
  Sale,
  SaleStatusEnum,
} from 'src/domain/entities/sale.entity';
import { MembershipStatusEnum } from 'src/domain/enums/membership-status.enum';
import { RepositoryError } from 'src/domain/errors/repository.error';
import { SaleDetailDraft } from 'src/domain/repositories/sale.repository';
import { Result } from 'src/shared/result';
import { CreateCashSaleUseCase } from './create-cash-sale.use-case';
import { CreateInstallmentsSaleUseCase } from './create-installments-sale.use-case';

const USER_ID = '22222222-2222-4222-8222-222222222222';
const CASH_ID = '55555555-5555-4555-8555-555555555555';
const CUSTOMER_ID = '66666666-6666-4666-8666-666666666666';
const CATEGORY_ID = '33333333-3333-4333-8333-333333333333';
const SALE_ID = '77777777-7777-4777-8777-777777777777';
const PRODUCT_ID = '11111111-1111-4111-8111-111111111111';
const MONTHLY = '44444444-4444-4444-8444-444444444441';
const WEEKLY = '44444444-4444-4444-8444-444444444442';
const OLD_SALE = '88888888-8888-4888-8888-888888888888';

/** 2026-11-15T03:00Z = 2026-11-14 22:00 en Bogotá (en UTC ya es día 15). */
const NOW = new Date('2026-11-15T03:00:00.000Z');
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

interface MembershipRow {
  id: string;
  customerId: string;
  planId: string;
  saleId: string;
  startDate: Date;
  endDate: Date;
  status: MembershipStatusEnum;
}

interface Db {
  userActive: boolean;
  customer: { id: string; isActive: boolean } | null;
  plans: Record<
    string,
    {
      name: string;
      price: number;
      durationDays: number | null;
      durationMonths: number | null;
      isActive: boolean;
    }
  >;
  product: { stock: number; price: number; name: string };
  memberships: MembershipRow[];
  sales: Array<{ sale: Sale; details: SaleDetailDraft[] }>;
  movements: InventoryMovement[];
}

function makeDb(): Db {
  return {
    userActive: true,
    customer: { id: CUSTOMER_ID, isActive: true },
    plans: {
      [MONTHLY]: {
        name: 'Mensual',
        price: 80_000,
        durationDays: null,
        durationMonths: 1,
        isActive: true,
      },
      [WEEKLY]: {
        name: 'Semana',
        price: 25_000,
        durationDays: 7,
        durationMonths: null,
        isActive: true,
      },
    },
    product: { stock: 10, price: 10_000, name: 'Agua' },
    memberships: [],
    sales: [],
    movements: [],
  };
}

function cloneDb(db: Db): Db {
  return {
    ...db,
    customer: db.customer ? { ...db.customer } : null,
    product: { ...db.product },
    memberships: db.memberships.map((m) => ({ ...m })),
    sales: [...db.sales],
    movements: [...db.movements],
  };
}

function toMembership(row: MembershipRow): Membership {
  return Membership.fromPersistence({
    ...row,
    createdAt: NOW,
    updatedAt: NOW,
  });
}

function makeRepos(holder: { db: Db }, calls: string[]) {
  const ok = <T>(v: T) => Result.ok<T, RepositoryError>(v);
  const log =
    <A extends unknown[], R>(name: string, fn: (...args: A) => R) =>
    (...args: A): R => {
      calls.push(name);
      return fn(...args);
    };

  return {
    userRepository: {
      findById: jest.fn(
        log('user.findById', async () =>
          ok({ id: USER_ID, isActive: holder.db.userActive } as never),
        ),
      ),
    },
    customerRepository: {
      findById: jest.fn(
        log('customer.findById', async (id: string) =>
          ok(
            holder.db.customer && holder.db.customer.id === id
              ? ({ ...holder.db.customer } as never)
              : null,
          ),
        ),
      ),
    },
    cashRegisterRepository: {
      lockOpenForSale: jest.fn(log('cash.lock', async () => ok(true))),
    },
    membershipPlanRepository: {
      findById: jest.fn(
        log('plan.findById', async (id: string) => {
          const plan = holder.db.plans[id];
          return ok(
            plan
              ? MembershipPlan.fromPersistence({
                  id,
                  ...plan,
                  createdAt: NOW,
                  updatedAt: NOW,
                })
              : null,
          );
        }),
      ),
    },
    productRepository: {
      findById: jest.fn(
        log('product.findById', async (id: string) =>
          ok(
            id === PRODUCT_ID
              ? Product.fromPersistence({
                  id,
                  categoryId: CATEGORY_ID,
                  name: holder.db.product.name,
                  price: holder.db.product.price,
                  stock: holder.db.product.stock,
                  isActive: true,
                  createdAt: NOW,
                  updatedAt: NOW,
                })
              : null,
          ),
        ),
      ),
      increaseStock: jest.fn(),
      decreaseStock: jest.fn(
        log('product.decreaseStock', async (_id: string, quantity: number) => {
          holder.db.product.stock -= quantity;
          return ok<void>(undefined);
        }),
      ),
    },
    saleRepository: {
      register: jest.fn(
        log(
          'sale.register',
          async (sale: Sale, details: SaleDetailDraft[]) => {
            const saved = Sale.fromPersistence({
              id: SALE_ID,
              saleNumber: 45,
              cashRegisterId: sale.cashRegisterId,
              userId: sale.userId,
              customerId: sale.customerId,
              paymentType: sale.paymentType,
              total: sale.total,
              pendingBalance: sale.pendingBalance,
              status: sale.status,
              createdAt: NOW,
              updatedAt: NOW,
              cancelledAt: null,
              cancelledById: null,
              cancellationReason: null,
            });
            holder.db.sales.push({ sale: saved, details });
            return ok(saved);
          },
        ),
      ),
    },
    inventoryMovementRepository: {
      create: jest.fn(
        log('movement.create', async (movement: InventoryMovement) => {
          holder.db.movements.push(movement);
          return ok(movement);
        }),
      ),
    },
    membershipRepository: {
      lockCustomer: jest.fn(
        log('membership.lockCustomer', async (id: string) =>
          ok(holder.db.customer?.id === id),
        ),
      ),
      expireOverdue: jest.fn(
        log(
          'membership.expireOverdue',
          async (today: Date, customerId?: string) => {
            let n = 0;
            for (const m of holder.db.memberships) {
              if (
                m.status === MembershipStatusEnum.ACTIVE &&
                m.endDate.getTime() <= today.getTime() &&
                (customerId === undefined || m.customerId === customerId)
              ) {
                m.status = MembershipStatusEnum.EXPIRED;
                n++;
              }
            }
            return ok(n);
          },
        ),
      ),
      findLatestActiveEndDate: jest.fn(
        log(
          'membership.findLatestActiveEndDate',
          async (customerId: string, today: Date) => {
            const ends = holder.db.memberships
              .filter(
                (m) =>
                  m.customerId === customerId &&
                  m.status === MembershipStatusEnum.ACTIVE &&
                  m.endDate.getTime() > today.getTime(),
              )
              .map((m) => m.endDate.getTime());
            return ok(ends.length ? new Date(Math.max(...ends)) : null);
          },
        ),
      ),
      create: jest.fn(
        log('membership.create', async (membership: Membership) => {
          const row: MembershipRow = {
            id: `99999999-9999-4999-8999-00000000000${holder.db.memberships.length}`,
            customerId: membership.customerId,
            planId: membership.planId,
            saleId: membership.saleId,
            startDate: membership.startDate,
            endDate: membership.endDate,
            status: membership.status,
          };
          holder.db.memberships.push(row);
          return ok(toMembership(row));
        }),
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

function setup(mutate?: (db: Db) => void) {
  const holder = { db: makeDb() };
  mutate?.(holder.db);
  const calls: string[] = [];
  const repos = makeRepos(holder, calls);
  const uow = new RollbackUnitOfWork(
    holder,
    repos as unknown as UnitOfWorkRepositories,
  );
  const clock = () => NOW;
  const logger = new FakeAppLogger();
  return {
    holder,
    repos,
    calls,
    logger,
    cash: new CreateCashSaleUseCase(uow, logger, clock),
    installments: new CreateInstallmentsSaleUseCase(uow, logger, clock),
  };
}

function activeMembership(
  start: string,
  end: string,
  status = MembershipStatusEnum.ACTIVE,
): MembershipRow {
  return {
    id: `aaaaaaaa-aaaa-4aaa-8aaa-${start.replace(/-/g, '')}0000`,
    customerId: CUSTOMER_ID,
    planId: MONTHLY,
    saleId: OLD_SALE,
    startDate: day(start),
    endDate: day(end),
    status,
  };
}

describe('registerSale con líneas de plan', () => {
  it('precio y nombre del plan salen de la BD; crea membresía ACTIVE con saleId', async () => {
    const { cash, holder } = setup();

    const result = await cash.execute(USER_ID, {
      cashRegisterId: CASH_ID,
      customerId: CUSTOMER_ID,
      items: [{ planId: MONTHLY }],
      paymentMethod: 'CASH',
      total: 1,
    } as never);

    expect(result.isSuccess()).toBe(true);
    const out = result.getValue();
    expect(out.total).toBe(80_000);
    expect(out.status).toBe(SaleStatusEnum.PAID);
    expect(out.items).toEqual([
      {
        productId: null,
        planId: MONTHLY,
        description: 'Mensual',
        quantity: 1,
        unitPrice: 80_000,
        subtotal: 80_000,
      },
    ]);
    expect(holder.db.sales[0].details).toEqual([
      {
        planId: MONTHLY,
        description: 'Mensual',
        quantity: 1,
        unitPrice: 80_000,
        subtotal: 80_000,
      },
    ]);
    expect(holder.db.memberships).toHaveLength(1);
    const [membership] = holder.db.memberships;
    expect(membership.saleId).toBe(SALE_ID);
    expect(membership.customerId).toBe(CUSTOMER_ID);
    expect(membership.status).toBe(MembershipStatusEnum.ACTIVE);
    expect(out.memberships).toHaveLength(1);
    expect(out.memberships[0]).toMatchObject({
      planId: MONTHLY,
      saleId: SALE_ID,
      status: MembershipStatusEnum.ACTIVE,
    });
  });

  it('sin membresía vigente empieza HOY en Bogotá (no en UTC)', async () => {
    const { cash, holder } = setup((db) => {
      // Vencida y cancelada no cuentan para encadenar.
      db.memberships.push(
        activeMembership('2026-10-01', '2026-11-01'),
        activeMembership(
          '2026-11-10',
          '2026-12-10',
          MembershipStatusEnum.CANCELLED,
        ),
      );
    });

    const result = await cash.execute(USER_ID, {
      cashRegisterId: CASH_ID,
      customerId: CUSTOMER_ID,
      items: [{ planId: WEEKLY }],
      paymentMethod: 'TRANSFER',
    });

    expect(result.isSuccess()).toBe(true);
    expect(result.getValue().memberships[0]).toMatchObject({
      startDate: '2026-11-14',
      endDate: '2026-11-21',
      isCurrent: true,
    });
    // La vencida quedó marcada EXPIRED por expireOverdue.
    expect(holder.db.memberships[0].status).toBe(MembershipStatusEnum.EXPIRED);
  });

  it('renovación: empieza en el mayor endDate de las ACTIVE vigentes', async () => {
    const { cash } = setup((db) => {
      db.memberships.push(
        activeMembership('2026-11-01', '2026-11-20'),
        activeMembership('2026-11-20', '2026-12-01'),
      );
    });

    const result = await cash.execute(USER_ID, {
      cashRegisterId: CASH_ID,
      customerId: CUSTOMER_ID,
      items: [{ planId: MONTHLY }],
      paymentMethod: 'CASH',
    });

    expect(result.getValue().memberships[0]).toMatchObject({
      startDate: '2026-12-01',
      endDate: '2027-01-01',
      status: MembershipStatusEnum.ACTIVE,
      isCurrent: false,
    });
  });

  it('orden de bloqueos: caja → cliente → expirar → vigente → productos → escrituras', async () => {
    const { cash, calls, repos } = setup();

    await cash.execute(USER_ID, {
      cashRegisterId: CASH_ID,
      customerId: CUSTOMER_ID,
      items: [{ productId: PRODUCT_ID, quantity: 1 }, { planId: MONTHLY }],
      paymentMethod: 'CASH',
    });

    const order = (name: string) => calls.indexOf(name);
    expect(order('cash.lock')).toBeLessThan(order('membership.lockCustomer'));
    expect(order('membership.lockCustomer')).toBeLessThan(
      order('customer.findById'),
    );
    expect(order('membership.lockCustomer')).toBeLessThan(
      order('membership.expireOverdue'),
    );
    expect(order('membership.expireOverdue')).toBeLessThan(
      order('membership.findLatestActiveEndDate'),
    );
    expect(order('membership.findLatestActiveEndDate')).toBeLessThan(
      order('product.decreaseStock'),
    );
    expect(order('sale.register')).toBeLessThan(order('membership.create'));
    expect(repos.membershipRepository.expireOverdue).toHaveBeenCalledWith(
      day('2026-11-14'),
      CUSTOMER_ID,
    );
  });

  it('venta mixta: stock y movimiento solo para productos; total incluye el plan', async () => {
    const { cash, holder, repos } = setup();

    const result = await cash.execute(USER_ID, {
      cashRegisterId: CASH_ID,
      customerId: CUSTOMER_ID,
      items: [{ planId: WEEKLY }, { productId: PRODUCT_ID, quantity: 3 }],
      paymentMethod: 'CASH',
    });

    expect(result.getValue().total).toBe(25_000 + 30_000);
    expect(holder.db.product.stock).toBe(7);
    expect(repos.productRepository.decreaseStock).toHaveBeenCalledTimes(1);
    expect(holder.db.movements).toHaveLength(1);
    expect(holder.db.movements[0].productId).toBe(PRODUCT_ID);
    expect(holder.db.memberships).toHaveLength(1);
  });

  it('venta de solo productos no bloquea cliente ni crea membresías', async () => {
    const { cash, repos } = setup();

    await cash.execute(USER_ID, {
      cashRegisterId: CASH_ID,
      customerId: CUSTOMER_ID,
      items: [{ productId: PRODUCT_ID, quantity: 1 }],
      paymentMethod: 'CASH',
    });

    expect(repos.membershipRepository.lockCustomer).not.toHaveBeenCalled();
    expect(repos.membershipRepository.create).not.toHaveBeenCalled();
  });

  it('plan sin cliente (contado) -> VALIDATION sin tocar la BD', async () => {
    const { cash, repos } = setup();

    const result = await cash.execute(USER_ID, {
      cashRegisterId: CASH_ID,
      items: [{ planId: MONTHLY }],
      paymentMethod: 'CASH',
    });

    expect(result.getError().kind).toBe('VALIDATION');
    expect(result.getError().code).toBe(
      SaleErrorCode.CUSTOMER_REQUIRED_FOR_PLAN,
    );
    expect(repos.cashRegisterRepository.lockOpenForSale).not.toHaveBeenCalled();
  });

  it('plan inactivo -> CONFLICT SALE_PLAN_INACTIVE sin escrituras', async () => {
    const { cash, holder, repos } = setup((db) => {
      db.plans[MONTHLY].isActive = false;
    });

    const result = await cash.execute(USER_ID, {
      cashRegisterId: CASH_ID,
      customerId: CUSTOMER_ID,
      items: [{ planId: MONTHLY }],
      paymentMethod: 'CASH',
    });

    expect(result.getError().kind).toBe('CONFLICT');
    expect(result.getError().code).toBe(SaleErrorCode.PLAN_INACTIVE);
    expect(repos.saleRepository.register).not.toHaveBeenCalled();
    expect(holder.db.memberships).toHaveLength(0);
  });

  it('plan inexistente -> NOT_FOUND SALE_PLAN_NOT_FOUND', async () => {
    const { cash } = setup();

    const result = await cash.execute(USER_ID, {
      cashRegisterId: CASH_ID,
      customerId: CUSTOMER_ID,
      items: [{ planId: '44444444-4444-4444-8444-000000000000' }],
      paymentMethod: 'CASH',
    });

    expect(result.getError().kind).toBe('NOT_FOUND');
    expect(result.getError().code).toBe(SaleErrorCode.PLAN_NOT_FOUND);
  });

  it('cliente inactivo -> CONFLICT SALE_CUSTOMER_INACTIVE (también sin plan)', async () => {
    const { cash, repos } = setup((db) => {
      db.customer.isActive = false;
    });

    for (const items of [
      [{ planId: MONTHLY }],
      [{ productId: PRODUCT_ID, quantity: 1 }],
    ]) {
      const result = await cash.execute(USER_ID, {
        cashRegisterId: CASH_ID,
        customerId: CUSTOMER_ID,
        items,
        paymentMethod: 'CASH',
      });
      expect(result.getError().kind).toBe('CONFLICT');
      expect(result.getError().code).toBe(SaleErrorCode.CUSTOMER_INACTIVE);
    }
    expect(repos.saleRepository.register).not.toHaveBeenCalled();
  });

  it('cliente inexistente -> NOT_FOUND SALE_CUSTOMER_NOT_FOUND', async () => {
    const { cash } = setup((db) => {
      db.customer = null;
    });

    const result = await cash.execute(USER_ID, {
      cashRegisterId: CASH_ID,
      customerId: CUSTOMER_ID,
      items: [{ planId: MONTHLY }],
      paymentMethod: 'CASH',
    });

    expect(result.getError().kind).toBe('NOT_FOUND');
    expect(result.getError().code).toBe(SaleErrorCode.CUSTOMER_NOT_FOUND);
  });

  it('usuario inactivo -> FORBIDDEN AUTH_INACTIVE_ACCOUNT antes de bloquear la caja', async () => {
    const { cash, repos } = setup((db) => {
      db.userActive = false;
    });

    const result = await cash.execute(USER_ID, {
      cashRegisterId: CASH_ID,
      items: [{ productId: PRODUCT_ID, quantity: 1 }],
      paymentMethod: 'CASH',
    });

    expect(result.getError().kind).toBe('FORBIDDEN');
    expect(result.getError().code).toBe(AuthErrorCode.INACTIVE_ACCOUNT);
    expect(repos.cashRegisterRepository.lockOpenForSale).not.toHaveBeenCalled();
  });

  it('a plazos con plan: venta PENDING y membresía ACTIVE de inmediato', async () => {
    const { installments, holder } = setup();

    const result = await installments.execute(USER_ID, {
      cashRegisterId: CASH_ID,
      customerId: CUSTOMER_ID,
      items: [{ planId: MONTHLY }],
      initialPayment: { amount: 30_000, method: 'CASH' },
    });

    expect(result.getValue().status).toBe(SaleStatusEnum.PENDING);
    expect(result.getValue().paymentType).toBe(PaymentTypeEnum.INSTALLMENTS);
    expect(result.getValue().pendingBalance).toBe(50_000);
    expect(holder.db.memberships[0].status).toBe(MembershipStatusEnum.ACTIVE);
    expect(result.getValue().memberships[0].startDate).toBe('2026-11-14');
  });

  it('fallo al crear la membresía revierte venta y stock', async () => {
    const { cash, holder, repos } = setup();
    repos.membershipRepository.create.mockResolvedValueOnce(
      Result.fail(RepositoryError.unknown('boom')),
    );

    const result = await cash.execute(USER_ID, {
      cashRegisterId: CASH_ID,
      customerId: CUSTOMER_ID,
      items: [{ productId: PRODUCT_ID, quantity: 2 }, { planId: MONTHLY }],
      paymentMethod: 'CASH',
    });

    expect(result.isFailure()).toBe(true);
    expect(holder.db.sales).toHaveLength(0);
    expect(holder.db.memberships).toHaveLength(0);
    expect(holder.db.product.stock).toBe(10);
  });

  it('más de un plan, o producto y plan en la misma línea -> VALIDATION', async () => {
    const { cash, repos } = setup();

    for (const items of [
      [{ planId: MONTHLY }, { planId: WEEKLY }],
      [{ planId: MONTHLY }, { planId: MONTHLY.toUpperCase() }],
      [{ productId: PRODUCT_ID, planId: MONTHLY, quantity: 1 }],
      [{ planId: MONTHLY, quantity: 2 }],
    ]) {
      const result = await cash.execute(USER_ID, {
        cashRegisterId: CASH_ID,
        customerId: CUSTOMER_ID,
        items,
        paymentMethod: 'CASH',
      } as never);
      expect(result.getError().kind).toBe('VALIDATION');
      expect(result.getError().code).toBe(SaleErrorCode.INVALID_ITEMS);
    }
    expect(repos.cashRegisterRepository.lockOpenForSale).not.toHaveBeenCalled();
  });
});

describe('Logs de registro de venta con plan', () => {
  it('sale.registered incluye la membresía creada con su inicio encadenado (renovación)', async () => {
    const { cash, logger } = setup((db) => {
      db.memberships.push(activeMembership('2026-11-20', '2026-12-01'));
    });

    const result = await cash.execute(USER_ID, {
      cashRegisterId: CASH_ID,
      customerId: CUSTOMER_ID,
      items: [{ productId: PRODUCT_ID, quantity: 1 }, { planId: MONTHLY }],
      paymentMethod: 'CASH',
    });

    expect(result.isSuccess()).toBe(true);
    const out = result.getValue();
    const entry = logger.find('sale.registered');
    expect(entry?.level).toBe('info');
    expect(entry?.data).toMatchObject({
      saleId: SALE_ID,
      customerId: CUSTOMER_ID,
      itemCount: 2,
      productLineCount: 1,
      membershipPlanLineCount: 1,
    });
    expect(entry?.data?.memberships).toEqual([
      {
        membershipId: out.memberships[0].id,
        planId: MONTHLY,
        startDate: '2026-12-01',
        endDate: '2027-01-01',
        chainedRenewal: true,
      },
    ]);
  });

  it('sin membresía vigente: chainedRenewal false y startDate = hoy (Bogotá)', async () => {
    const { cash, logger } = setup();

    await cash.execute(USER_ID, {
      cashRegisterId: CASH_ID,
      customerId: CUSTOMER_ID,
      items: [{ planId: WEEKLY }],
      paymentMethod: 'TRANSFER',
    });

    expect(logger.find('sale.registered')?.data?.memberships).toEqual([
      expect.objectContaining({
        planId: WEEKLY,
        startDate: '2026-11-14',
        endDate: '2026-11-21',
        chainedRenewal: false,
      }),
    ]);
  });

  it('fallo al crear la membresía (rollback): sin sale.registered, con sale.register.failed', async () => {
    const { cash, logger, repos } = setup();
    repos.membershipRepository.create.mockResolvedValueOnce(
      Result.fail(RepositoryError.unavailable('db caída')),
    );

    const result = await cash.execute(USER_ID, {
      cashRegisterId: CASH_ID,
      customerId: CUSTOMER_ID,
      items: [{ planId: MONTHLY }],
      paymentMethod: 'CASH',
    });

    expect(result.isFailure()).toBe(true);
    expect(logger.has('sale.registered')).toBe(false);
    expect(logger.find('sale.register.failed')).toMatchObject({
      level: 'warn',
      data: {
        paymentType: PaymentTypeEnum.CASH,
        cashRegisterId: CASH_ID,
        customerId: CUSTOMER_ID,
        itemCount: 1,
        code: 'UNAVAILABLE',
      },
    });
  });

  it('plan inactivo (rechazo de negocio): ningún log', async () => {
    const { cash, logger } = setup((db) => {
      db.plans[MONTHLY].isActive = false;
    });

    await cash.execute(USER_ID, {
      cashRegisterId: CASH_ID,
      customerId: CUSTOMER_ID,
      items: [{ planId: MONTHLY }],
      paymentMethod: 'CASH',
    });

    expect(logger.entries).toEqual([]);
  });
});
