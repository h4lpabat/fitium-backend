import { ApplicationError } from 'src/application/errors/application.error';
import { SaleItemErrorCode } from 'src/application/errors/sale-item-error-codes';
import {
  UnitOfWork,
  UnitOfWorkRepositories,
} from 'src/application/shared/unit-of-work';
import { SaleItem } from 'src/domain/entities/sale-item.entity';
import {
  PaymentTypeEnum,
  Sale,
  SaleStatusEnum,
} from 'src/domain/entities/sale.entity';
import { RepositoryError } from 'src/domain/errors/repository.error';
import { Result } from 'src/shared/result';
import { FindByIdSaleItemUseCase } from './find-by-id-sale-item.use-case';
import { FindSaleItemsBySaleUseCase } from './find-sale-items-by-sale.use-case';

const SALE_ID = '77777777-7777-4777-8777-777777777777';
const MISSING_ID = '99999999-9999-4999-8999-999999999999';
const ITEM_ID = '33333333-3333-4333-8333-333333333333';
const ITEM_ID_2 = '33333333-3333-4333-8333-333333333334';
const PRODUCT_ID = '11111111-1111-4111-8111-111111111111';
const PLAN_ID = '44444444-4444-4444-8444-444444444444';
const CASH_ID = '55555555-5555-4555-8555-555555555555';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const NOW = new Date('2026-01-10T10:00:00.000Z');

function makeSale(): Sale {
  return Sale.fromPersistence({
    id: SALE_ID,
    saleNumber: 45,
    cashRegisterId: CASH_ID,
    userId: USER_ID,
    customerId: null,
    paymentType: PaymentTypeEnum.CASH,
    total: 80_000,
    pendingBalance: 0,
    status: SaleStatusEnum.PAID,
    createdAt: NOW,
    updatedAt: NOW,
    cancelledAt: null,
    cancelledById: null,
    cancellationReason: null,
  });
}

function makeItem(
  id: string,
  overrides: Partial<Parameters<typeof SaleItem.fromPersistence>[0]> = {},
): SaleItem {
  return SaleItem.fromPersistence({
    id,
    saleId: SALE_ID,
    productId: PRODUCT_ID,
    planId: null,
    description: 'Proteína Whey 2 lb',
    quantity: 3,
    unitPrice: 25_000,
    subtotal: 75_000,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  }).getValue();
}

const ok = <T>(value: T) => Result.ok<T, RepositoryError>(value);
const fail = <T>(error: RepositoryError) =>
  Result.fail<T, RepositoryError>(error);

/** UnitOfWork falso: ejecuta el trabajo y reporta lo que lance (como Prisma). */
class FakeUnitOfWork extends UnitOfWork {
  constructor(private readonly repos: UnitOfWorkRepositories) {
    super();
  }

  async execute<T>(
    work: (repos: UnitOfWorkRepositories) => Promise<T>,
  ): Promise<Result<T, Error>> {
    try {
      return Result.ok(await work(this.repos));
    } catch (error) {
      return Result.fail(error as Error);
    }
  }
}

function setup() {
  const repos = {
    saleRepository: {
      findById: jest.fn(async (id: string) =>
        ok<Sale | null>(id === SALE_ID ? makeSale() : null),
      ),
    },
    saleItemRepository: {
      findById: jest.fn(async (id: string) =>
        ok<SaleItem | null>(id === ITEM_ID ? makeItem(ITEM_ID) : null),
      ),
      findBySaleId: jest.fn(async () =>
        ok<SaleItem[]>([
          makeItem(ITEM_ID),
          makeItem(ITEM_ID_2, {
            productId: null,
            planId: PLAN_ID,
            description: 'Plan mensual',
            quantity: 1,
            unitPrice: 5_000,
            subtotal: 5_000,
          }),
        ]),
      ),
    },
  };
  const unitOfWork = new FakeUnitOfWork(
    repos as unknown as UnitOfWorkRepositories,
  );

  return {
    repos,
    findById: new FindByIdSaleItemUseCase(unitOfWork),
    findBySale: new FindSaleItemsBySaleUseCase(unitOfWork),
  };
}

function appError(result: Result<unknown, ApplicationError>) {
  expect(result.isFailure()).toBe(true);
  const error = result.getError();
  expect(error).toBeInstanceOf(ApplicationError);
  return error;
}

describe('FindByIdSaleItemUseCase', () => {
  it('devuelve la línea mapeada a DTO', async () => {
    const { findById, repos } = setup();

    const result = await findById.execute(ITEM_ID);

    expect(result.isSuccess()).toBe(true);
    expect(result.getValue()).toEqual({
      id: ITEM_ID,
      saleId: SALE_ID,
      productId: PRODUCT_ID,
      planId: null,
      description: 'Proteína Whey 2 lb',
      quantity: 3,
      unitPrice: 25_000,
      subtotal: 75_000,
      createdAt: NOW,
    });
    expect(repos.saleItemRepository.findById).toHaveBeenCalledWith(ITEM_ID);
  });

  it('404 con código propio si la línea no existe', async () => {
    const { findById } = setup();

    const error = appError(await findById.execute(MISSING_ID));

    expect(error.kind).toBe('NOT_FOUND');
    expect(error.code).toBe(SaleItemErrorCode.NOT_FOUND);
  });

  it('traduce un error de repositorio (BD caída → INFRASTRUCTURE)', async () => {
    const { findById, repos } = setup();
    repos.saleItemRepository.findById.mockResolvedValueOnce(
      fail<SaleItem | null>(RepositoryError.unavailable()),
    );

    const error = appError(await findById.execute(ITEM_ID));

    expect(error.kind).toBe('INFRASTRUCTURE');
  });

  it('dato corrupto en BD (RepositoryError.unknown) → INTERNAL sin filtrar detalles', async () => {
    const { findById, repos } = setup();
    repos.saleItemRepository.findById.mockResolvedValueOnce(
      fail<SaleItem | null>(
        RepositoryError.unknown('Los datos almacenados no son válidos'),
      ),
    );

    const error = appError(await findById.execute(ITEM_ID));

    expect(error.kind).toBe('INTERNAL');
    expect(error.message).toBe('Error interno del servidor');
  });

  it('un fallo no reconocido se reporta como FIND_FAILED', async () => {
    const { findById, repos } = setup();
    repos.saleItemRepository.findById.mockRejectedValueOnce(
      new TypeError('boom'),
    );

    const error = appError(await findById.execute(ITEM_ID));

    expect(error.kind).toBe('INTERNAL');
    expect(error.code).toBe(SaleItemErrorCode.FIND_FAILED);
  });
});

describe('FindSaleItemsBySaleUseCase', () => {
  it('devuelve las líneas de la venta (producto y plan) en orden', async () => {
    const { findBySale, repos } = setup();

    const result = await findBySale.execute(SALE_ID);

    expect(result.isSuccess()).toBe(true);
    const items = result.getValue();
    expect(items.map((item) => item.id)).toEqual([ITEM_ID, ITEM_ID_2]);
    expect(items[1]).toMatchObject({
      productId: null,
      planId: PLAN_ID,
      subtotal: 5_000,
    });
    expect(repos.saleItemRepository.findBySaleId).toHaveBeenCalledWith(SALE_ID);
  });

  it('devuelve lista vacía si la venta existe pero no tiene líneas', async () => {
    const { findBySale, repos } = setup();
    repos.saleItemRepository.findBySaleId.mockResolvedValueOnce(
      ok<SaleItem[]>([]),
    );

    const result = await findBySale.execute(SALE_ID);

    expect(result.getValue()).toEqual([]);
  });

  it('404 SALE_ITEM_SALE_NOT_FOUND si la venta no existe (sin consultar líneas)', async () => {
    const { findBySale, repos } = setup();

    const error = appError(await findBySale.execute(MISSING_ID));

    expect(error.kind).toBe('NOT_FOUND');
    expect(error.code).toBe(SaleItemErrorCode.SALE_NOT_FOUND);
    expect(repos.saleItemRepository.findBySaleId).not.toHaveBeenCalled();
  });

  it('traduce un error del repositorio de ventas', async () => {
    const { findBySale, repos } = setup();
    repos.saleRepository.findById.mockResolvedValueOnce(
      fail<Sale | null>(RepositoryError.validation('UUID inválido')),
    );

    const error = appError(await findBySale.execute(SALE_ID));

    expect(error.kind).toBe('VALIDATION');
    expect(repos.saleItemRepository.findBySaleId).not.toHaveBeenCalled();
  });

  it('traduce un error del repositorio de líneas', async () => {
    const { findBySale, repos } = setup();
    repos.saleItemRepository.findBySaleId.mockResolvedValueOnce(
      fail<SaleItem[]>(RepositoryError.unavailable()),
    );

    const error = appError(await findBySale.execute(SALE_ID));

    expect(error.kind).toBe('INFRASTRUCTURE');
  });

  it('un fallo no reconocido se reporta como FIND_FAILED', async () => {
    const { findBySale, repos } = setup();
    repos.saleRepository.findById.mockRejectedValueOnce(new Error('boom'));

    const error = appError(await findBySale.execute(SALE_ID));

    expect(error.code).toBe(SaleItemErrorCode.FIND_FAILED);
  });
});
