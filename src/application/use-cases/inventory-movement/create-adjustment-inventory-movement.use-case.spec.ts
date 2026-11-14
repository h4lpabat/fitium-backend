import { CreateAdjustmentInventoryMovementSchema } from 'src/api/dtos/inventory-movement/create-inventory-movement.request';
import { InventoryErrorCode } from 'src/application/errors/inventory-error-codes';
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
import { CreateAdjustmentInventoryMovementUseCase } from './create-adjustment-inventory-movement.use-case';

const PRODUCT_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const CATEGORY_ID = '33333333-3333-4333-8333-333333333333';
const MOVEMENT_ID = '44444444-4444-4444-8444-444444444444';

function makeProduct(stock: number): Product {
  return Product.fromPersistence({
    id: PRODUCT_ID,
    categoryId: CATEGORY_ID,
    name: 'Proteina Whey',
    price: 100_000,
    stock,
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
}

/**
 * Repositorio de producto en memoria que imita las operaciones atómicas:
 * `decreaseStock` falla con INSUFFICIENT_STOCK si no alcanza.
 */
function makeProductRepository(stock: number | null) {
  const state = { stock: stock ?? 0 };

  return {
    state,
    findById: jest.fn(async () =>
      Result.ok<Product | null, RepositoryError>(
        stock === null ? null : makeProduct(state.stock),
      ),
    ),
    increaseStock: jest.fn(async (_id: string, quantity: number) => {
      state.stock += quantity;
      return Result.ok<void, RepositoryError>(undefined);
    }),
    decreaseStock: jest.fn(async (_id: string, quantity: number) => {
      if (state.stock < quantity) {
        return Result.fail<void, RepositoryError>(
          RepositoryError.insufficientStock(),
        );
      }
      state.stock -= quantity;
      return Result.ok<void, RepositoryError>(undefined);
    }),
    create: jest.fn(),
    update: jest.fn(),
    changeStatus: jest.fn(),
    findAll: jest.fn(),
  };
}

function makeMovementRepository() {
  return {
    create: jest.fn(async (movement: InventoryMovement) =>
      Result.ok<InventoryMovement, RepositoryError>(
        InventoryMovement.fromPersistence({
          id: MOVEMENT_ID,
          productId: movement.productId,
          userId: movement.userId,
          saleId: movement.saleId,
          type: movement.type,
          quantity: movement.quantity,
          createdAt: new Date(),
          updatedAt: new Date(),
        }),
      ),
    ),
    update: jest.fn(),
    findAll: jest.fn(),
    findById: jest.fn(),
  };
}

function makeUserRepository() {
  return {
    findById: jest.fn(async () =>
      Result.ok<User | null, RepositoryError>({
        id: USER_ID,
      } as unknown as User),
    ),
  };
}

/** UnitOfWork falso con la misma semántica que PrismaUnitOfWork. */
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

function setup(stock: number | null) {
  const productRepository = makeProductRepository(stock);
  const inventoryMovementRepository = makeMovementRepository();
  const userRepository = makeUserRepository();

  const unitOfWork = new FakeUnitOfWork({
    productRepository,
    inventoryMovementRepository,
    userRepository,
  } as unknown as UnitOfWorkRepositories);

  return {
    useCase: new CreateAdjustmentInventoryMovementUseCase(unitOfWork),
    productRepository,
    inventoryMovementRepository,
  };
}

describe('CreateAdjustmentInventoryMovementUseCase', () => {
  it('ajuste +5 sobre stock 20: increaseStock(5) y movimiento ADJUSTMENT +5', async () => {
    const { useCase, productRepository, inventoryMovementRepository } =
      setup(20);

    const result = await useCase.execute(USER_ID, {
      productId: PRODUCT_ID,
      quantity: 5,
    });

    expect(result.isSuccess()).toBe(true);
    expect(productRepository.increaseStock).toHaveBeenCalledWith(PRODUCT_ID, 5);
    expect(productRepository.decreaseStock).not.toHaveBeenCalled();
    expect(productRepository.update).not.toHaveBeenCalled();
    expect(productRepository.state.stock).toBe(25);

    const movement = inventoryMovementRepository.create.mock
      .calls[0][0] as InventoryMovement;
    expect(movement.type).toBe(InventoryMovementTypeEnum.ADJUSTMENT);
    expect(movement.quantity).toBe(5);
    expect(result.getValue().quantity).toBe(5);
  });

  it('ajuste -5 sobre stock 20: decreaseStock(5) y movimiento ADJUSTMENT -5', async () => {
    const { useCase, productRepository, inventoryMovementRepository } =
      setup(20);

    const result = await useCase.execute(USER_ID, {
      productId: PRODUCT_ID,
      quantity: -5,
    });

    expect(result.isSuccess()).toBe(true);
    expect(productRepository.decreaseStock).toHaveBeenCalledWith(
      PRODUCT_ID,
      5,
    );
    expect(productRepository.state.stock).toBe(15);
    const movement = inventoryMovementRepository.create.mock
      .calls[0][0] as InventoryMovement;
    expect(movement.quantity).toBe(-5);
  });

  it('ajuste -30 sobre stock 20: INSUFFICIENT_STOCK -> CONFLICT y sin movimiento', async () => {
    const { useCase, productRepository, inventoryMovementRepository } =
      setup(20);

    const result = await useCase.execute(USER_ID, {
      productId: PRODUCT_ID,
      quantity: -30,
    });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().kind).toBe('CONFLICT');
    expect(result.getError().code).toBe(InventoryErrorCode.INSUFFICIENT_STOCK);
    expect(productRepository.decreaseStock).toHaveBeenCalledWith(
      PRODUCT_ID,
      30,
    );
    expect(productRepository.state.stock).toBe(20);
    expect(inventoryMovementRepository.create).not.toHaveBeenCalled();
  });

  it('el repositorio es la autoridad: snapshot obsoleto con stock suficiente pero UPDATE condicionado falla -> CONFLICT', async () => {
    const { useCase, productRepository, inventoryMovementRepository } =
      setup(50);
    // Otro proceso vendió entre la lectura y la escritura.
    productRepository.decreaseStock.mockResolvedValueOnce(
      Result.fail(RepositoryError.insufficientStock()),
    );

    const result = await useCase.execute(USER_ID, {
      productId: PRODUCT_ID,
      quantity: -30,
    });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().kind).toBe('CONFLICT');
    expect(inventoryMovementRepository.create).not.toHaveBeenCalled();
  });

  it('producto inexistente -> NOT_FOUND sin tocar stock', async () => {
    const { useCase, productRepository, inventoryMovementRepository } =
      setup(null);

    const result = await useCase.execute(USER_ID, {
      productId: PRODUCT_ID,
      quantity: -1,
    });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().kind).toBe('NOT_FOUND');
    expect(productRepository.decreaseStock).not.toHaveBeenCalled();
    expect(productRepository.increaseStock).not.toHaveBeenCalled();
    expect(inventoryMovementRepository.create).not.toHaveBeenCalled();
  });
});

describe('CreateAdjustmentInventoryMovementSchema', () => {
  it('rechaza un ajuste de 0', () => {
    const parsed = CreateAdjustmentInventoryMovementSchema.safeParse({
      productId: PRODUCT_ID,
      quantity: 0,
    });
    expect(parsed.success).toBe(false);
  });

  it('rechaza cantidades no enteras', () => {
    const parsed = CreateAdjustmentInventoryMovementSchema.safeParse({
      productId: PRODUCT_ID,
      quantity: 1.5,
    });
    expect(parsed.success).toBe(false);
  });

  it('rechaza magnitudes por encima del tope', () => {
    expect(
      CreateAdjustmentInventoryMovementSchema.safeParse({
        productId: PRODUCT_ID,
        quantity: -1_000_001,
      }).success,
    ).toBe(false);
  });

  it('acepta deltas negativos y positivos', () => {
    expect(
      CreateAdjustmentInventoryMovementSchema.safeParse({
        productId: PRODUCT_ID,
        quantity: -3,
      }).success,
    ).toBe(true);
    expect(
      CreateAdjustmentInventoryMovementSchema.safeParse({
        productId: PRODUCT_ID,
        quantity: 7,
      }).success,
    ).toBe(true);
  });
});
