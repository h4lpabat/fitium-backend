import { CreateInventoryMovementSchema } from 'src/api/dtos/inventory-movement/create-inventory-movement.request';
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
import { User } from 'src/domain/entities/user.entity';
import { RepositoryError } from 'src/domain/errors/repository.error';
import { Result } from 'src/shared/result';
import { CreateInInventoryMovementUseCase } from './create-in-inventory-movement.use-case';

const PRODUCT_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const CATEGORY_ID = '33333333-3333-4333-8333-333333333333';
const MOVEMENT_ID = '44444444-4444-4444-8444-444444444444';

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
  const product = Product.fromPersistence({
    id: PRODUCT_ID,
    categoryId: CATEGORY_ID,
    name: 'Creatina 300 g',
    price: 80_000,
    stock: 10,
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  const productRepository = {
    findById: jest.fn(async () =>
      Result.ok<Product | null, RepositoryError>(product),
    ),
    increaseStock: jest.fn(async () =>
      Result.ok<void, RepositoryError>(undefined),
    ),
    decreaseStock: jest.fn(),
    update: jest.fn(),
  };

  const inventoryMovementRepository = {
    create: jest.fn(async (movement: InventoryMovement) =>
      Result.ok<InventoryMovement, RepositoryError>(
        InventoryMovement.fromPersistence({
          id: MOVEMENT_ID,
          productId: movement.productId,
          userId: movement.userId,
          saleId: null,
          type: movement.type,
          quantity: movement.quantity,
          createdAt: new Date(),
          updatedAt: new Date(),
        }),
      ),
    ),
  };

  const userRepository = {
    findById: jest.fn(async () =>
      Result.ok<User | null, RepositoryError>({
        id: USER_ID,
      } as unknown as User),
    ),
  };

  const logger = new FakeAppLogger();

  const useCase = new CreateInInventoryMovementUseCase(
    new FakeUnitOfWork({
      productRepository,
      inventoryMovementRepository,
      userRepository,
    } as unknown as UnitOfWorkRepositories),
    logger,
  );

  return { useCase, logger, productRepository, inventoryMovementRepository };
}

describe('CreateInInventoryMovementUseCase', () => {
  it('IN de 5: increaseStock atómico (no update absoluto) y movimiento IN +5', async () => {
    const { useCase, productRepository, inventoryMovementRepository } = setup();

    const result = await useCase.execute(USER_ID, {
      productId: PRODUCT_ID,
      quantity: 5,
    });

    expect(result.isSuccess()).toBe(true);
    expect(productRepository.increaseStock).toHaveBeenCalledWith(PRODUCT_ID, 5);
    expect(productRepository.update).not.toHaveBeenCalled();
    const movement = inventoryMovementRepository.create.mock
      .calls[0][0] as InventoryMovement;
    expect(movement.type).toBe(InventoryMovementTypeEnum.IN);
    expect(movement.quantity).toBe(5);
  });

  it('si increaseStock devuelve NOT_FOUND -> NOT_FOUND y sin movimiento', async () => {
    const { useCase, productRepository, inventoryMovementRepository } = setup();
    productRepository.increaseStock.mockResolvedValueOnce(
      Result.fail(RepositoryError.notFound()),
    );

    const result = await useCase.execute(USER_ID, {
      productId: PRODUCT_ID,
      quantity: 5,
    });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().kind).toBe('NOT_FOUND');
    expect(inventoryMovementRepository.create).not.toHaveBeenCalled();
  });

  it('si el registro del movimiento falla, el error se lanza (rollback de la transacción)', async () => {
    const { useCase, inventoryMovementRepository } = setup();
    inventoryMovementRepository.create.mockResolvedValueOnce(
      Result.fail(RepositoryError.unavailable()),
    );

    const result = await useCase.execute(USER_ID, {
      productId: PRODUCT_ID,
      quantity: 5,
    });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().kind).toBe('INFRASTRUCTURE');
  });
});

describe('CreateInInventoryMovementUseCase (logs)', () => {
  it('logger roto tras el commit: la operación igual responde éxito (sin 500 ni reintento duplicado)', async () => {
    const { useCase, logger } = setup();
    logger.breakWith(new Error('logger roto'));

    const result = await useCase.execute(USER_ID, {
      productId: PRODUCT_ID,
      quantity: 5,
    });

    expect(result.isSuccess()).toBe(true);
    expect(logger.events()).toEqual(['inventory.stock_in.registered']);
  });

  it('entrada registrada: info inventory.stock_in.registered con stock leído y esperado', async () => {
    const { useCase, logger } = setup();

    await useCase.execute(USER_ID, { productId: PRODUCT_ID, quantity: 5 });

    expect(logger.entries).toEqual([
      {
        level: 'info',
        event: 'inventory.stock_in.registered',
        data: {
          movementId: MOVEMENT_ID,
          productId: PRODUCT_ID,
          quantity: 5,
          observedStock: 10,
          expectedStockAfter: 15,
        },
        error: undefined,
      },
    ]);
  });

  it('producto inexistente (404): no registra nada', async () => {
    const { useCase, logger, productRepository } = setup();
    productRepository.increaseStock.mockResolvedValueOnce(
      Result.fail(RepositoryError.notFound()),
    );

    await useCase.execute(USER_ID, { productId: PRODUCT_ID, quantity: 5 });

    expect(logger.entries).toEqual([]);
  });

  it('fallo de BD al guardar el movimiento (rollback): warn inventory.stock_in.failed y sin registered', async () => {
    const { useCase, logger, inventoryMovementRepository } = setup();
    inventoryMovementRepository.create.mockResolvedValueOnce(
      Result.fail(RepositoryError.unavailable()),
    );

    const result = await useCase.execute(USER_ID, {
      productId: PRODUCT_ID,
      quantity: 5,
    });

    expect(logger.entries).toHaveLength(1);
    const entry = logger.entries[0];
    expect(entry.level).toBe('warn');
    expect(entry.event).toBe('inventory.stock_in.failed');
    expect(entry.data).toEqual({
      productId: PRODUCT_ID,
      quantity: 5,
      code: result.getError().code,
    });
    expect(entry.error).toBeUndefined();
  });
});

describe('CreateInventoryMovementSchema (IN)', () => {
  it('rechaza cero, negativos y decimales', () => {
    for (const quantity of [0, -1, 1.5]) {
      expect(
        CreateInventoryMovementSchema.safeParse({
          productId: PRODUCT_ID,
          quantity,
        }).success,
      ).toBe(false);
    }
  });
});
