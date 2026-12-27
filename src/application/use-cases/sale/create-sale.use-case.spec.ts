import {
  CreateCashSaleSchema,
  CreateInstallmentsSaleSchema,
} from 'src/api/dtos/sale/create-sale.request';
import { InventoryErrorCode } from 'src/application/errors/inventory-error-codes';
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
import { Product } from 'src/domain/entities/product.entity';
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
const CASH_ID = '55555555-5555-4555-8555-555555555555';
const CUSTOMER_ID = '66666666-6666-4666-8666-666666666666';
const CATEGORY_ID = '33333333-3333-4333-8333-333333333333';
const SALE_ID = '77777777-7777-4777-8777-777777777777';
const P1 = '11111111-1111-4111-8111-111111111111';
const P2 = '11111111-1111-4111-8111-222222222222';

interface ProductRow {
  id: string;
  name: string;
  price: number;
  stock: number;
  isActive: boolean;
}

/**
 * "Base de datos" en memoria. El UnitOfWork falso toma una copia antes del
 * trabajo y la restaura si el callback lanza: misma semántica que
 * PrismaUnitOfWork (rollback solo si lanza).
 */
interface Db {
  cashOpen: boolean;
  products: Record<string, ProductRow>;
  sales: Array<{
    sale: Sale;
    details: SaleDetailDraft[];
    payments: SalePaymentDraft[];
  }>;
  movements: InventoryMovement[];
}

function makeDb(): Db {
  return {
    cashOpen: true,
    products: {
      [P1]: {
        id: P1,
        name: 'Proteina',
        price: 100_000,
        stock: 10,
        isActive: true,
      },
      [P2]: {
        id: P2,
        name: 'Creatina',
        price: 50_000,
        stock: 5,
        isActive: true,
      },
    },
    sales: [],
    movements: [],
  };
}

function cloneDb(db: Db): Db {
  return {
    cashOpen: db.cashOpen,
    products: Object.fromEntries(
      Object.entries(db.products).map(([k, v]) => [k, { ...v }]),
    ),
    sales: [...db.sales],
    movements: [...db.movements],
  };
}

function toProduct(row: ProductRow): Product {
  return Product.fromPersistence({
    id: row.id,
    categoryId: CATEGORY_ID,
    name: row.name,
    price: row.price,
    stock: row.stock,
    isActive: row.isActive,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
}

function makeRepos(holder: { db: Db }) {
  const ok = <T>(v: T) => Result.ok<T, RepositoryError>(v);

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
      findById: jest.fn(async (id: string) => {
        const row = holder.db.products[id];
        return ok(row ? toProduct(row) : null);
      }),
      increaseStock: jest.fn(),
      decreaseStock: jest.fn(async (id: string, quantity: number) => {
        const row = holder.db.products[id];
        if (!row || row.stock < quantity) {
          return Result.fail<void, RepositoryError>(
            RepositoryError.insufficientStock(),
          );
        }
        row.stock -= quantity;
        return ok<void>(undefined);
      }),
    },
    saleRepository: {
      register: jest.fn(
        async (
          sale: Sale,
          details: SaleDetailDraft[],
          payments: SalePaymentDraft[],
        ) => {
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
            createdAt: new Date(),
            updatedAt: new Date(),
            cancelledAt: null,
            cancelledById: null,
            cancellationReason: null,
          });
          holder.db.sales.push({ sale: saved, details, payments });
          return ok(saved);
        },
      ),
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

describe('CreateCashSaleUseCase', () => {
  it('calcula el total con el precio de la BD e ignora el total del cliente', async () => {
    const { cash, holder } = setup();

    const result = await cash.execute(USER_ID, {
      cashRegisterId: CASH_ID,
      items: [
        { productId: P1, quantity: 2 },
        { productId: P2, quantity: 1 },
      ],
      paymentMethod: 'CASH',
      // Un cliente antiguo/malicioso que intenta fijar el total.
      total: 1,
      pendingBalance: 0,
    } as never);

    expect(result.isSuccess()).toBe(true);
    const out = result.getValue();
    expect(out.total).toBe(250_000);
    expect(out.status).toBe(SaleStatusEnum.PAID);
    expect(out.paymentType).toBe(PaymentTypeEnum.CASH);
    expect(out.pendingBalance).toBe(0);
    expect(out.payments).toEqual([
      { amount: 250_000, method: PaymentMethodEnum.CASH },
    ]);
    expect(out.items).toEqual([
      {
        productId: P1,
        planId: null,
        description: 'Proteina',
        quantity: 2,
        unitPrice: 100_000,
        subtotal: 200_000,
      },
      {
        productId: P2,
        planId: null,
        description: 'Creatina',
        quantity: 1,
        unitPrice: 50_000,
        subtotal: 50_000,
      },
    ]);

    const [stored] = holder.db.sales;
    expect(stored.sale.total).toBe(250_000);
    expect(stored.payments).toEqual([
      {
        cashRegisterId: CASH_ID,
        userId: USER_ID,
        amount: 250_000,
        method: PaymentMethodEnum.CASH,
      },
    ]);
    expect(holder.db.products[P1].stock).toBe(8);
    expect(holder.db.products[P2].stock).toBe(4);
  });

  it('crea un movimiento SALE por línea con saleId y cantidad negativa', async () => {
    const { cash, holder } = setup();

    await cash.execute(USER_ID, {
      cashRegisterId: CASH_ID,
      items: [
        { productId: P2, quantity: 3 },
        { productId: P1, quantity: 2 },
      ],
      paymentMethod: 'TRANSFER',
    });

    expect(holder.db.movements).toHaveLength(2);
    for (const movement of holder.db.movements) {
      expect(movement.type).toBe(InventoryMovementTypeEnum.SALE);
      expect(movement.saleId).toBe(SALE_ID);
      expect(movement.quantity).toBeLessThan(0);
    }
    const byProduct = Object.fromEntries(
      holder.db.movements.map((m) => [m.productId, m.quantity]),
    );
    expect(byProduct).toEqual({ [P1]: -2, [P2]: -3 });
  });

  it('descuenta stock en orden de productId (orden de bloqueo estable)', async () => {
    const { cash, repos } = setup();

    await cash.execute(USER_ID, {
      cashRegisterId: CASH_ID,
      items: [
        { productId: P2, quantity: 1 },
        { productId: P1, quantity: 1 },
      ],
      paymentMethod: 'CASH',
    });

    const order = repos.productRepository.decreaseStock.mock.calls.map(
      (call) => call[0],
    );
    expect(order).toEqual([P1, P2]);
  });

  it('producto inactivo -> CONFLICT sin ninguna escritura', async () => {
    const { cash, holder, repos } = setup((db) => {
      db.products[P2].isActive = false;
    });

    const result = await cash.execute(USER_ID, {
      cashRegisterId: CASH_ID,
      items: [
        { productId: P1, quantity: 1 },
        { productId: P2, quantity: 1 },
      ],
      paymentMethod: 'CASH',
    });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().kind).toBe('CONFLICT');
    expect(result.getError().code).toBe(SaleErrorCode.PRODUCT_INACTIVE);
    expect(repos.productRepository.decreaseStock).not.toHaveBeenCalled();
    expect(repos.saleRepository.register).not.toHaveBeenCalled();
    expect(repos.inventoryMovementRepository.create).not.toHaveBeenCalled();
    expect(holder.db.products[P1].stock).toBe(10);
  });

  it('producto inexistente -> NOT_FOUND', async () => {
    const { cash, repos } = setup();

    const result = await cash.execute(USER_ID, {
      cashRegisterId: CASH_ID,
      items: [
        { productId: '99999999-9999-4999-8999-999999999999', quantity: 1 },
      ],
      paymentMethod: 'CASH',
    });

    expect(result.getError().kind).toBe('NOT_FOUND');
    expect(result.getError().code).toBe(SaleErrorCode.PRODUCT_NOT_FOUND);
    expect(repos.saleRepository.register).not.toHaveBeenCalled();
  });

  it('stock insuficiente en la segunda línea -> CONFLICT y rollback completo', async () => {
    const { cash, holder } = setup();

    const result = await cash.execute(USER_ID, {
      cashRegisterId: CASH_ID,
      items: [
        { productId: P1, quantity: 2 },
        { productId: P2, quantity: 6 }, // stock 5
      ],
      paymentMethod: 'CASH',
    });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().kind).toBe('CONFLICT');
    expect(result.getError().code).toBe(InventoryErrorCode.INSUFFICIENT_STOCK);
    // Rollback: ni venta, ni pagos, ni movimientos, y el stock de P1 intacto.
    expect(holder.db.sales).toHaveLength(0);
    expect(holder.db.movements).toHaveLength(0);
    expect(holder.db.products[P1].stock).toBe(10);
    expect(holder.db.products[P2].stock).toBe(5);
  });

  it('un fallo DESPUÉS de crear la venta también revierte venta y pagos', async () => {
    const { cash, holder, repos } = setup();
    repos.inventoryMovementRepository.create.mockResolvedValueOnce(
      Result.fail(RepositoryError.unknown('boom')),
    );

    const result = await cash.execute(USER_ID, {
      cashRegisterId: CASH_ID,
      items: [{ productId: P1, quantity: 1 }],
      paymentMethod: 'CASH',
    });

    expect(result.isFailure()).toBe(true);
    expect(repos.saleRepository.register).toHaveBeenCalled();
    expect(holder.db.sales).toHaveLength(0);
    expect(holder.db.products[P1].stock).toBe(10);
  });

  it('caja cerrada o inexistente -> CONFLICT antes de leer productos', async () => {
    const { cash, repos, holder } = setup((db) => {
      db.cashOpen = false;
    });

    const result = await cash.execute(USER_ID, {
      cashRegisterId: CASH_ID,
      items: [{ productId: P1, quantity: 1 }],
      paymentMethod: 'CASH',
    });

    expect(result.getError().kind).toBe('CONFLICT');
    expect(result.getError().code).toBe(SaleErrorCode.CASH_REGISTER_NOT_OPEN);
    expect(repos.cashRegisterRepository.lockOpenForSale).toHaveBeenCalledWith(
      CASH_ID,
    );
    expect(repos.productRepository.findById).not.toHaveBeenCalled();
    expect(holder.db.sales).toHaveLength(0);
  });

  it('total por encima de 99.999.999 -> VALIDATION sin escrituras', async () => {
    const { cash, repos } = setup((db) => {
      db.products[P1].price = 50_000_000;
      db.products[P1].stock = 100;
    });

    const result = await cash.execute(USER_ID, {
      cashRegisterId: CASH_ID,
      items: [{ productId: P1, quantity: 2 }],
      paymentMethod: 'CASH',
    });

    expect(result.getError().kind).toBe('VALIDATION');
    expect(result.getError().code).toBe(SaleErrorCode.TOTAL_OUT_OF_RANGE);
    expect(repos.productRepository.decreaseStock).not.toHaveBeenCalled();
    expect(repos.saleRepository.register).not.toHaveBeenCalled();
  });

  it('recorta la descripción a 150 caracteres', async () => {
    const { cash } = setup((db) => {
      db.products[P1].name = 'x'.repeat(200);
    });

    const result = await cash.execute(USER_ID, {
      cashRegisterId: CASH_ID,
      items: [{ productId: P1, quantity: 1 }],
      paymentMethod: 'CASH',
    });

    expect(result.getValue().items[0].description).toHaveLength(150);
  });
});

describe('CreateInstallmentsSaleUseCase', () => {
  it('con abono inicial: PENDING, saldo = total - abono y un pago', async () => {
    const { installments, holder } = setup();

    const result = await installments.execute(USER_ID, {
      cashRegisterId: CASH_ID,
      customerId: CUSTOMER_ID,
      items: [{ productId: P1, quantity: 1 }],
      initialPayment: { amount: 30_000, method: 'TRANSFER' },
    });

    expect(result.isSuccess()).toBe(true);
    const out = result.getValue();
    expect(out.total).toBe(100_000);
    expect(out.pendingBalance).toBe(70_000);
    expect(out.status).toBe(SaleStatusEnum.PENDING);
    expect(out.paymentType).toBe(PaymentTypeEnum.INSTALLMENTS);
    expect(holder.db.sales[0].payments).toEqual([
      {
        cashRegisterId: CASH_ID,
        userId: USER_ID,
        amount: 30_000,
        method: PaymentMethodEnum.TRANSFER,
      },
    ]);
    expect(holder.db.movements).toHaveLength(1);
  });

  it('sin abono inicial: saldo = total y ningún pago', async () => {
    const { installments, holder } = setup();

    const result = await installments.execute(USER_ID, {
      cashRegisterId: CASH_ID,
      customerId: CUSTOMER_ID,
      items: [{ productId: P2, quantity: 2 }],
    });

    expect(result.getValue().pendingBalance).toBe(100_000);
    expect(holder.db.sales[0].payments).toEqual([]);
  });

  it('abono inicial >= total -> VALIDATION (400) sin escrituras', async () => {
    const { installments, holder, repos } = setup();

    const result = await installments.execute(USER_ID, {
      cashRegisterId: CASH_ID,
      customerId: CUSTOMER_ID,
      items: [{ productId: P1, quantity: 1 }],
      initialPayment: { amount: 100_000, method: 'CASH' },
    });

    expect(result.getError().kind).toBe('VALIDATION');
    expect(result.getError().code).toBe(
      SaleErrorCode.INITIAL_PAYMENT_NOT_LESS_THAN_TOTAL,
    );
    expect(repos.productRepository.decreaseStock).not.toHaveBeenCalled();
    expect(holder.db.sales).toHaveLength(0);
  });

  it('sin customerId -> VALIDATION', async () => {
    const { installments, repos } = setup();

    const result = await installments.execute(USER_ID, {
      cashRegisterId: CASH_ID,
      items: [{ productId: P1, quantity: 1 }],
    } as never);

    expect(result.getError().kind).toBe('VALIDATION');
    expect(repos.cashRegisterRepository.lockOpenForSale).not.toHaveBeenCalled();
  });
});

describe('Logs de registro de venta', () => {
  it('logger roto tras el commit: la operación igual responde éxito (sin 500 ni reintento duplicado)', async () => {
    const { cash, logger } = setup();
    logger.breakWith(new Error('logger roto'));

    const result = await cash.execute(USER_ID, {
      cashRegisterId: CASH_ID,
      items: [{ productId: P1, quantity: 1 }],
      paymentMethod: 'CASH',
    });

    expect(result.isSuccess()).toBe(true);
    expect(logger.events()).toEqual(['sale.registered']);
  });

  it('contado: un solo sale.registered (info) DESPUÉS de confirmar, con las claves exactas', async () => {
    const { cash, logger } = setup();

    const result = await cash.execute(USER_ID, {
      cashRegisterId: CASH_ID,
      items: [
        { productId: P1, quantity: 2 },
        { productId: P2, quantity: 1 },
      ],
      paymentMethod: 'TRANSFER',
    });

    expect(result.isSuccess()).toBe(true);
    expect(logger.events()).toEqual(['sale.registered']);
    const entry = logger.find('sale.registered');
    expect(entry?.level).toBe('info');
    expect(entry?.data).toEqual({
      saleId: SALE_ID,
      paymentType: PaymentTypeEnum.CASH,
      status: SaleStatusEnum.PAID,
      total: 250_000,
      paidAmount: 250_000,
      pendingBalance: 0,
      paymentMethod: PaymentMethodEnum.TRANSFER,
      cashRegisterId: CASH_ID,
      customerId: null,
      itemCount: 2,
      productLineCount: 2,
      membershipPlanLineCount: 0,
      memberships: [],
    });
  });

  it('a plazos con abono inicial: paidAmount = abono y pendingBalance = resto', async () => {
    const { installments, logger } = setup();

    await installments.execute(USER_ID, {
      cashRegisterId: CASH_ID,
      customerId: CUSTOMER_ID,
      items: [{ productId: P1, quantity: 1 }],
      initialPayment: { amount: 30_000, method: 'TRANSFER' },
    });

    expect(logger.find('sale.registered')?.data).toEqual({
      saleId: SALE_ID,
      paymentType: PaymentTypeEnum.INSTALLMENTS,
      status: SaleStatusEnum.PENDING,
      total: 100_000,
      paidAmount: 30_000,
      pendingBalance: 70_000,
      paymentMethod: PaymentMethodEnum.TRANSFER,
      cashRegisterId: CASH_ID,
      customerId: CUSTOMER_ID,
      itemCount: 1,
      productLineCount: 1,
      membershipPlanLineCount: 0,
      memberships: [],
    });
  });

  it('a plazos sin abono: paidAmount 0 y paymentMethod null', async () => {
    const { installments, logger } = setup();

    await installments.execute(USER_ID, {
      cashRegisterId: CASH_ID,
      customerId: CUSTOMER_ID,
      items: [{ productId: P2, quantity: 2 }],
    });

    expect(logger.find('sale.registered')?.data).toMatchObject({
      paidAmount: 0,
      pendingBalance: 100_000,
      paymentMethod: null,
    });
  });

  it('rollback por fallo de repositorio: NO hay sale.registered y sí un sale.register.failed (warn) sin el error', async () => {
    const { cash, logger, repos } = setup();
    const repoError = RepositoryError.unknown('boom');
    repos.inventoryMovementRepository.create.mockResolvedValueOnce(
      Result.fail(repoError),
    );

    const result = await cash.execute(USER_ID, {
      cashRegisterId: CASH_ID,
      items: [{ productId: P1, quantity: 1 }],
      paymentMethod: 'CASH',
    });

    expect(result.isFailure()).toBe(true);
    expect(logger.has('sale.registered')).toBe(false);
    expect(logger.events()).toEqual(['sale.register.failed']);
    const entry = logger.find('sale.register.failed');
    expect(entry?.level).toBe('warn');
    expect(entry?.data).toEqual({
      paymentType: PaymentTypeEnum.CASH,
      cashRegisterId: CASH_ID,
      customerId: null,
      itemCount: 1,
      code: 'UNKNOWN',
    });
    expect(entry?.error).toBeUndefined();
  });

  it('una excepción inesperada (no ApplicationError) también se registra como sale.register.failed', async () => {
    const { installments, logger, repos } = setup();
    repos.saleRepository.register.mockRejectedValueOnce(new Error('kaput'));

    const result = await installments.execute(USER_ID, {
      cashRegisterId: CASH_ID,
      customerId: CUSTOMER_ID,
      items: [{ productId: P1, quantity: 1 }],
    });

    expect(result.getError().code).toBe(SaleErrorCode.CREATE_FAILED);
    expect(logger.events()).toEqual(['sale.register.failed']);
    expect(logger.find('sale.register.failed')?.data).toEqual({
      paymentType: PaymentTypeEnum.INSTALLMENTS,
      cashRegisterId: CASH_ID,
      customerId: CUSTOMER_ID,
      itemCount: 1,
      code: SaleErrorCode.CREATE_FAILED,
    });
  });

  it('rechazos de negocio (caja cerrada, stock insuficiente, producto inactivo) y validaciones NO generan logs', async () => {
    const closed = setup((db) => {
      db.cashOpen = false;
    });
    await closed.cash.execute(USER_ID, {
      cashRegisterId: CASH_ID,
      items: [{ productId: P1, quantity: 1 }],
      paymentMethod: 'CASH',
    });
    expect(closed.logger.entries).toEqual([]);

    const noStock = setup((db) => {
      db.products[P2].stock = 0;
    });
    await noStock.cash.execute(USER_ID, {
      cashRegisterId: CASH_ID,
      items: [{ productId: P2, quantity: 1 }],
      paymentMethod: 'CASH',
    });
    expect(noStock.logger.entries).toEqual([]);

    const invalid = setup();
    await invalid.installments.execute(USER_ID, {
      cashRegisterId: CASH_ID,
      customerId: CUSTOMER_ID,
      items: [{ productId: P1, quantity: 1 }],
      initialPayment: { amount: 100_000, method: 'CASH' },
    });
    await invalid.cash.execute(USER_ID, {
      cashRegisterId: CASH_ID,
      items: [{ productId: P1, quantity: 1 }],
      paymentMethod: 'BITCOIN',
    } as never);
    expect(invalid.logger.entries).toEqual([]);
  });
});

describe('Esquemas de venta (zod)', () => {
  const item = { productId: P1, quantity: 1 };

  it('installments sin customerId -> 400', () => {
    expect(
      CreateInstallmentsSaleSchema.safeParse({
        cashRegisterId: CASH_ID,
        items: [item],
      }).success,
    ).toBe(false);
  });

  it('descarta total y pendingBalance enviados por el cliente', () => {
    const parsed = CreateCashSaleSchema.parse({
      cashRegisterId: CASH_ID,
      items: [item],
      paymentMethod: 'CASH',
      total: 1,
      pendingBalance: 5,
    });
    expect(parsed).not.toHaveProperty('total');
    expect(parsed).not.toHaveProperty('pendingBalance');
  });

  it('rechaza productos repetidos', () => {
    expect(
      CreateCashSaleSchema.safeParse({
        cashRegisterId: CASH_ID,
        items: [item, { productId: P1.toUpperCase(), quantity: 2 }],
        paymentMethod: 'CASH',
      }).success,
    ).toBe(false);
  });

  it('rechaza lista vacía, cantidades 0, > 10.000 o no enteras', () => {
    const base = { cashRegisterId: CASH_ID, paymentMethod: 'CASH' };
    expect(CreateCashSaleSchema.safeParse({ ...base, items: [] }).success).toBe(
      false,
    );
    for (const quantity of [0, 10_001, 1.5]) {
      expect(
        CreateCashSaleSchema.safeParse({
          ...base,
          items: [{ productId: P1, quantity }],
        }).success,
      ).toBe(false);
    }
  });

  it('rechaza más de 100 líneas', () => {
    const items = Array.from({ length: 101 }, (_, i) => ({
      productId: `11111111-1111-4111-8111-${String(i).padStart(12, '0')}`,
      quantity: 1,
    }));
    expect(
      CreateCashSaleSchema.safeParse({
        cashRegisterId: CASH_ID,
        items,
        paymentMethod: 'CASH',
      }).success,
    ).toBe(false);
  });

  it('contado exige paymentMethod válido', () => {
    expect(
      CreateCashSaleSchema.safeParse({
        cashRegisterId: CASH_ID,
        items: [item],
        paymentMethod: 'BITCOIN',
      }).success,
    ).toBe(false);
  });

  it('abono inicial debe ser entero positivo', () => {
    for (const amount of [0, -1, 10.5]) {
      expect(
        CreateInstallmentsSaleSchema.safeParse({
          cashRegisterId: CASH_ID,
          customerId: CUSTOMER_ID,
          items: [item],
          initialPayment: { amount, method: 'CASH' },
        }).success,
      ).toBe(false);
    }
  });
});

describe('Payment method rule for new sales (domain)', () => {
  it('cash sale paid with CARD -> VALIDATION PAYMENT_METHOD_NOT_ACCEPTED and no writes', async () => {
    const { cash, holder, repos } = setup();

    const result = await cash.execute(USER_ID, {
      cashRegisterId: CASH_ID,
      items: [{ productId: P1, quantity: 1 }],
      paymentMethod: PaymentMethodEnum.CARD,
    });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().kind).toBe('VALIDATION');
    expect(result.getError().code).toBe('PAYMENT_METHOD_NOT_ACCEPTED');
    expect(result.getError().message).toBe(
      'Solo se aceptan pagos en efectivo o transferencia',
    );
    expect(repos.productRepository.decreaseStock).not.toHaveBeenCalled();
    expect(repos.saleRepository.register).not.toHaveBeenCalled();
    expect(holder.db.sales).toHaveLength(0);
    expect(holder.db.products[P1].stock).toBe(10);
  });

  it('installments sale with a CARD initial payment -> VALIDATION PAYMENT_METHOD_NOT_ACCEPTED and no writes', async () => {
    const { installments, holder, repos } = setup();

    const result = await installments.execute(USER_ID, {
      cashRegisterId: CASH_ID,
      customerId: CUSTOMER_ID,
      items: [{ productId: P1, quantity: 1 }],
      initialPayment: { amount: 30_000, method: PaymentMethodEnum.CARD },
    });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().kind).toBe('VALIDATION');
    expect(result.getError().code).toBe('PAYMENT_METHOD_NOT_ACCEPTED');
    expect(repos.productRepository.decreaseStock).not.toHaveBeenCalled();
    expect(repos.saleRepository.register).not.toHaveBeenCalled();
    expect(holder.db.sales).toHaveLength(0);
  });

  it('installments sale without an initial payment is unaffected by the rule', async () => {
    const { installments } = setup();

    const result = await installments.execute(USER_ID, {
      cashRegisterId: CASH_ID,
      customerId: CUSTOMER_ID,
      items: [{ productId: P1, quantity: 1 }],
    });

    expect(result.isSuccess()).toBe(true);
  });
});
