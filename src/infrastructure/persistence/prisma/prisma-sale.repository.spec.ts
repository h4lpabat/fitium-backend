import {
  PaymentMethodEnum,
  PaymentTypeEnum,
  Sale,
  SaleStatusEnum,
} from 'src/domain/entities/sale.entity';
import { Prisma } from 'src/generated/prisma/client';
import { PrismaService } from 'src/prisma/prisma.service';
import { PrismaSaleRepository } from './prisma-sale.repository';

const CASH_ID = '55555555-5555-4555-8555-555555555555';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const CUSTOMER_ID = '66666666-6666-4666-8666-666666666666';
const PRODUCT_ID = '11111111-1111-4111-8111-111111111111';
const SALE_ID = '77777777-7777-4777-8777-777777777777';

describe('PrismaSaleRepository.register', () => {
  it('crea cabecera, detalle y pagos en un único create anidado y mapea el status', async () => {
    const create = jest.fn(async ({ data }) => ({
      id: SALE_ID,
      saleNumber: data.saleNumber,
      cashRegisterId: data.cashRegisterId,
      userId: data.userId,
      customerId: data.customerId,
      paymentType: data.paymentType,
      total: data.total,
      pendingBalance: data.pendingBalance,
      status: data.status,
      createdAt: new Date(),
      updatedAt: new Date(),
      cancelledAt: null,
      cancelledById: null,
      cancellationReason: null,
    }));
    const repository = new PrismaSaleRepository({
      sale: { create },
      $queryRaw: jest.fn(async () => [{ last_number: 46 }]),
    } as unknown as PrismaService);

    const sale = Sale.create({
      cashRegisterId: CASH_ID,
      userId: USER_ID,
      customerId: CUSTOMER_ID,
      paymentType: PaymentTypeEnum.INSTALLMENTS,
      total: 100_000,
      pendingBalance: 70_000,
      status: SaleStatusEnum.PENDING,
    }).getValue();

    const result = await repository.register(
      sale,
      [
        {
          productId: PRODUCT_ID,
          description: 'Proteina',
          quantity: 1,
          unitPrice: 100_000,
          subtotal: 100_000,
        },
      ],
      [
        {
          cashRegisterId: CASH_ID,
          userId: USER_ID,
          amount: 30_000,
          method: PaymentMethodEnum.CARD,
        },
      ],
    );

    const data = create.mock.calls[0][0].data;
    expect(data.total).toBe(100_000);
    expect(data.pendingBalance).toBe(70_000);
    expect(data.details).toEqual({
      create: [
        {
          productId: PRODUCT_ID,
          description: 'Proteina',
          quantity: 1,
          unitPrice: 100_000,
          subtotal: 100_000,
        },
      ],
    });
    expect(data.payments).toEqual({
      create: [
        {
          cashRegisterId: CASH_ID,
          userId: USER_ID,
          amount: 30_000,
          method: 'CARD',
        },
      ],
    });

    expect(data.saleNumber).toBe(46);
    expect(result.getValue().saleNumber).toBe(46);

    // I-03: el status sale del mapa de estados, no del de tipo de pago.
    const saved = result.getValue();
    expect(saved.status).toBe(SaleStatusEnum.PENDING);
    expect(saved.paymentType).toBe(PaymentTypeEnum.INSTALLMENTS);
  });
});

describe('PrismaSaleRepository: líneas de plan y filtros', () => {
  const PLAN_ID = '44444444-4444-4444-8444-444444444441';

  function saleRecord(data: Record<string, unknown> = {}) {
    return {
      id: SALE_ID,
      saleNumber: 45,
      cashRegisterId: CASH_ID,
      userId: USER_ID,
      customerId: CUSTOMER_ID,
      paymentType: 'CASH',
      total: 80_000,
      pendingBalance: 0,
      status: 'PAID',
      createdAt: new Date(),
      updatedAt: new Date(),
      cancelledAt: null,
      cancelledById: null,
      cancellationReason: null,
      ...data,
    };
  }

  it('una línea de plan se guarda con planId y sin productId', async () => {
    const create = jest.fn<Promise<ReturnType<typeof saleRecord>>, [unknown]>(
      async () => saleRecord(),
    );
    const repository = new PrismaSaleRepository({
      sale: { create },
      $queryRaw: jest.fn(async () => [{ last_number: 46 }]),
    } as unknown as PrismaService);
    const sale = Sale.create({
      cashRegisterId: CASH_ID,
      userId: USER_ID,
      customerId: CUSTOMER_ID,
      paymentType: PaymentTypeEnum.CASH,
      total: 80_000,
      pendingBalance: 0,
      status: SaleStatusEnum.PAID,
    }).getValue();

    await repository.register(
      sale,
      [
        {
          planId: PLAN_ID,
          description: 'Mensual',
          quantity: 1,
          unitPrice: 80_000,
          subtotal: 80_000,
        },
      ],
      [],
    );

    const args = create.mock.calls[0][0] as {
      data: { details: { create: Array<Record<string, unknown>> } };
    };
    const [line] = args.data.details.create;
    expect(line.planId).toBe(PLAN_ID);
    expect(line.productId).toBeUndefined();
  });

  it('findAll filtra por cliente y estado y valida el UUID del cliente', async () => {
    const findMany = jest.fn<
      Promise<ReturnType<typeof saleRecord>[]>,
      [unknown]
    >(async () => [saleRecord()]);
    const repository = new PrismaSaleRepository({
      sale: { findMany },
    } as unknown as PrismaService);

    await repository.findAll({
      customerId: CUSTOMER_ID.toUpperCase(),
      status: SaleStatusEnum.PENDING,
      cashRegisterId: CASH_ID,
    });

    expect(findMany).toHaveBeenCalledWith({
      where: {
        customerId: CUSTOMER_ID,
        status: 'PENDING',
        cashRegisterId: CASH_ID,
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });

    const invalid = await repository.findAll({ customerId: 'x' });
    expect(invalid.getError().code).toBe('VALIDATION');
    expect(findMany).toHaveBeenCalledTimes(1);
  });

  it('findPage: count + findMany con el mismo where, orden estable y skip/take de la página', async () => {
    const findMany = jest.fn<
      Promise<ReturnType<typeof saleRecord>[]>,
      [unknown]
    >(async () => [saleRecord()]);
    const count = jest.fn<Promise<number>, [unknown]>(async () => 41);
    const repository = new PrismaSaleRepository({
      sale: { findMany, count },
    } as unknown as PrismaService);
    const startDate = new Date('2026-11-01T05:00:00.000Z');

    const result = await repository.findPage(
      { customerId: CUSTOMER_ID.toUpperCase(), startDate },
      { page: 3, pageSize: 20 },
    );

    const where = {
      customerId: CUSTOMER_ID,
      createdAt: { gte: startDate, lte: undefined },
    };
    expect(count).toHaveBeenCalledWith({ where });
    expect(findMany).toHaveBeenCalledWith({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: 40,
      take: 20,
    });
    expect(result.getValue().total).toBe(41);
    expect(result.getValue().items).toHaveLength(1);
    expect(result.getValue().items[0].id).toBe(SALE_ID);
  });

  it('findPage: página o tamaño inválidos y UUID inválido -> VALIDATION sin consultar', async () => {
    const findMany = jest.fn();
    const count = jest.fn();
    const repository = new PrismaSaleRepository({
      sale: { findMany, count },
    } as unknown as PrismaService);

    for (const [filters, page] of [
      [{}, { page: 0, pageSize: 10 }],
      [{}, { page: 1.5, pageSize: 10 }],
      [{}, { page: 1, pageSize: 0 }],
      [{}, { page: 1, pageSize: 101 }],
      [{ customerId: 'x' }, { page: 1, pageSize: 10 }],
    ] as const) {
      const result = await repository.findPage(filters, page);
      expect(result.getError().code).toBe('VALIDATION');
    }
    expect(findMany).not.toHaveBeenCalled();
    expect(count).not.toHaveBeenCalled();
  });
});

describe('PrismaSaleRepository.update', () => {
  it('persiste los datos de cancelación (status, cancelledAt, cancelledById, cancellationReason)', async () => {
    const cancelledAt = new Date('2026-11-14T15:00:00.000Z');
    const update = jest.fn(
      async ({ data }: { data: Record<string, unknown> }) => ({
        id: SALE_ID,
        cashRegisterId: CASH_ID,
        userId: USER_ID,
        customerId: CUSTOMER_ID,
        paymentType: 'INSTALLMENTS',
        total: 100_000,
        pendingBalance: 70_000,
        status: data.status,
        createdAt: new Date('2026-11-14T10:00:00.000Z'),
        updatedAt: cancelledAt,
        cancelledAt: data.cancelledAt ?? null,
        cancelledById: data.cancelledById ?? null,
        cancellationReason: data.cancellationReason ?? null,
      }),
    );
    const repository = new PrismaSaleRepository({
      sale: { update },
    } as unknown as PrismaService);

    const persisted = Sale.fromPersistence({
      id: SALE_ID,
      saleNumber: 45,
      cashRegisterId: CASH_ID,
      userId: USER_ID,
      customerId: CUSTOMER_ID,
      paymentType: PaymentTypeEnum.INSTALLMENTS,
      total: 100_000,
      pendingBalance: 70_000,
      status: SaleStatusEnum.PENDING,
      createdAt: new Date('2026-11-14T10:00:00.000Z'),
      updatedAt: new Date('2026-11-14T10:00:00.000Z'),
      cancelledAt: null,
      cancelledById: null,
      cancellationReason: null,
    });
    const cancelled = persisted
      .cancel({
        cancelledById: USER_ID,
        reason: 'Cliente desistió',
        cancelledAt,
      })
      .getValue();

    const result = await repository.update(cancelled);

    const data = update.mock.calls[0][0].data;
    expect(data).toMatchObject({
      status: SaleStatusEnum.CANCELLED,
      pendingBalance: 70_000,
      cancelledAt,
      cancelledById: USER_ID,
      cancellationReason: 'Cliente desistió',
    });
    const saved = result.getValue();
    expect(saved.isCancelled()).toBe(true);
    expect(saved.cancelledById).toBe(USER_ID);
    expect(saved.cancellationReason).toBe('Cliente desistió');
    expect(saved.cancelledAt).toEqual(cancelledAt);
  });
});

describe('PrismaSaleRepository: idempotency key', () => {
  const KEY = '0f8fad5b-d9cb-469f-a165-70867728950e';

  function saleRecord(data: Record<string, unknown> = {}) {
    return {
      id: SALE_ID,
      saleNumber: 45,
      cashRegisterId: CASH_ID,
      userId: USER_ID,
      customerId: null,
      paymentType: 'CASH',
      total: 80_000,
      pendingBalance: 0,
      status: 'PAID',
      idempotencyKey: KEY,
      createdAt: new Date(),
      updatedAt: new Date(),
      cancelledAt: null,
      cancelledById: null,
      cancellationReason: null,
      ...data,
    };
  }

  function cashSale(): Sale {
    return Sale.create({
      cashRegisterId: CASH_ID,
      userId: USER_ID,
      customerId: null,
      paymentType: PaymentTypeEnum.CASH,
      total: 80_000,
      pendingBalance: 0,
      status: SaleStatusEnum.PAID,
    }).getValue();
  }

  it('register writes the key in the same create (sales.idempotency_key)', async () => {
    const create = jest.fn<
      Promise<ReturnType<typeof saleRecord>>,
      [{ data: Record<string, unknown> }]
    >(async () => saleRecord());
    const repository = new PrismaSaleRepository({
      sale: { create },
      $queryRaw: jest.fn(async () => [{ last_number: 46 }]),
    } as unknown as PrismaService);

    await repository.register(cashSale(), [], [], KEY);

    expect(create.mock.calls[0][0].data.idempotencyKey).toBe(KEY);
  });

  it('register without a key writes NULL', async () => {
    const create = jest.fn<
      Promise<ReturnType<typeof saleRecord>>,
      [{ data: Record<string, unknown> }]
    >(async () => saleRecord({ idempotencyKey: null }));
    const repository = new PrismaSaleRepository({
      sale: { create },
      $queryRaw: jest.fn(async () => [{ last_number: 46 }]),
    } as unknown as PrismaService);

    await repository.register(cashSale(), [], []);

    expect(create.mock.calls[0][0].data.idempotencyKey).toBeNull();
  });

  it('register: P2002 on idempotency_key -> DUPLICATE with the field in meta', async () => {
    const create = jest.fn(async () => {
      throw new Prisma.PrismaClientKnownRequestError(
        'Unique constraint failed on the fields: (`idempotency_key`)',
        {
          code: 'P2002',
          clientVersion: 'test',
          meta: { target: ['idempotency_key'] },
        },
      );
    });
    const repository = new PrismaSaleRepository({
      sale: { create },
      $queryRaw: jest.fn(async () => [{ last_number: 46 }]),
    } as unknown as PrismaService);

    const result = await repository.register(cashSale(), [], [], KEY);

    expect(result.isFailure()).toBe(true);
    expect(result.getError().code).toBe('DUPLICATE');
    expect(result.getError().meta?.field).toBe('idempotency_key');
  });

  it('findByIdempotencyKey: unique lookup by key, mapped to the domain', async () => {
    const findUnique = jest.fn(async () => saleRecord());
    const repository = new PrismaSaleRepository({
      sale: { findUnique },
    } as unknown as PrismaService);

    const result = await repository.findByIdempotencyKey(KEY.toUpperCase());

    expect(findUnique).toHaveBeenCalledWith({
      where: { idempotencyKey: KEY },
    });
    expect(result.getValue()?.id).toBe(SALE_ID);
  });

  it('findByIdempotencyKey: no sale -> null', async () => {
    const findUnique = jest.fn(async () => null);
    const repository = new PrismaSaleRepository({
      sale: { findUnique },
    } as unknown as PrismaService);

    const result = await repository.findByIdempotencyKey(KEY);

    expect(result.isSuccess()).toBe(true);
    expect(result.getValue()).toBeNull();
  });

  it('findByIdempotencyKey: malformed key -> VALIDATION without querying', async () => {
    const findUnique = jest.fn();
    const repository = new PrismaSaleRepository({
      sale: { findUnique },
    } as unknown as PrismaService);

    const result = await repository.findByIdempotencyKey('not-a-uuid');

    expect(result.isFailure()).toBe(true);
    expect(result.getError().code).toBe('VALIDATION');
    expect(findUnique).not.toHaveBeenCalled();
  });
});

describe('PrismaSaleRepository: sale numbers', () => {
  function newSale(): Sale {
    return Sale.create({
      cashRegisterId: CASH_ID,
      userId: USER_ID,
      paymentType: PaymentTypeEnum.CASH,
      total: 10_000,
    }).getValue();
  }

  it('register takes the next number from the counter in one atomic UPDATE', async () => {
    const queryRaw = jest.fn<
      Promise<Array<{ last_number: number }>>,
      [TemplateStringsArray]
    >(async () => [{ last_number: 1 }]);
    const create = jest.fn(async () => Promise.reject(new Error('stop')));
    const repository = new PrismaSaleRepository({
      sale: { create },
      $queryRaw: queryRaw,
    } as unknown as PrismaService);

    await repository.register(newSale(), [], []);

    const statement = queryRaw.mock.calls[0][0].join(' ').replace(/\s+/g, ' ');
    expect(statement).toContain('UPDATE "sale_number_counter"');
    expect(statement).toContain('"last_number" + 1');
    expect(statement).toContain('RETURNING "last_number"');
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({ saleNumber: 1 }),
    });
  });

  it('register fails without inserting the sale when the counter is missing', async () => {
    const create = jest.fn();
    const repository = new PrismaSaleRepository({
      sale: { create },
      $queryRaw: jest.fn(async () => []),
    } as unknown as PrismaService);

    const result = await repository.register(newSale(), [], []);

    expect(result.isFailure()).toBe(true);
    expect(create).not.toHaveBeenCalled();
  });

  it('register reports a transaction timeout as retryable while waiting for its number', async () => {
    // Prisma 7 throws P2028 as a plain error class, not KnownRequestError.
    const timeout = Object.assign(new Error('Transaction already closed'), {
      name: 'TransactionManagerError',
      code: 'P2028',
    });
    const repository = new PrismaSaleRepository({
      sale: { create: jest.fn() },
      $queryRaw: jest.fn(async () => Promise.reject(timeout)),
    } as unknown as PrismaService);

    const result = await repository.register(newSale(), [], []);

    expect(result.getError().code).toBe('UNAVAILABLE');
  });

  it('findPage filters by sale number', async () => {
    const count = jest.fn(async () => 0);
    const repository = new PrismaSaleRepository({
      sale: { count, findMany: jest.fn(async () => []) },
    } as unknown as PrismaService);

    await repository.findPage({ saleNumber: 45 }, { page: 1, pageSize: 1 });

    expect(count).toHaveBeenCalledWith({ where: { saleNumber: 45 } });
  });

  it('findSaleNumbers asks once per distinct sale and maps id -> number', async () => {
    const findMany = jest.fn(async () => [{ id: SALE_ID, saleNumber: 45 }]);
    const repository = new PrismaSaleRepository({
      sale: { findMany },
    } as unknown as PrismaService);

    const result = await repository.findSaleNumbers([SALE_ID, SALE_ID]);

    expect(findMany).toHaveBeenCalledWith({
      where: { id: { in: [SALE_ID] } },
      select: { id: true, saleNumber: true },
    });
    expect(result.getValue().get(SALE_ID)).toBe(45);
  });

  it('findSaleNumbers does not query for an empty list', async () => {
    const findMany = jest.fn();
    const repository = new PrismaSaleRepository({
      sale: { findMany },
    } as unknown as PrismaService);

    expect((await repository.findSaleNumbers([])).getValue().size).toBe(0);
    expect(findMany).not.toHaveBeenCalled();
  });
});
