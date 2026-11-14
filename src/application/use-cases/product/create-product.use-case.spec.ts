import { CreateProductSchema } from 'src/api/dtos/product/create-cash-register.request';
import {
  UnitOfWork,
  UnitOfWorkRepositories,
} from 'src/application/shared/unit-of-work';
import { Category } from 'src/domain/entities/category.entity';
import {
  InventoryMovement,
  InventoryMovementTypeEnum,
} from 'src/domain/entities/inventory-movement.entity';
import { Product } from 'src/domain/entities/product.entity';
import { User } from 'src/domain/entities/user.entity';
import { RepositoryError } from 'src/domain/errors/repository.error';
import { CategoryRepository } from 'src/domain/repositories/category.repository';
import { Result } from 'src/shared/result';
import { CreateProductUseCase } from './create-product.use-case';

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
  const productRepository = {
    create: jest.fn(async (product: Product) =>
      Result.ok<Product, RepositoryError>(
        Product.fromPersistence({
          id: PRODUCT_ID,
          categoryId: product.categoryId,
          name: product.name,
          price: product.price,
          stock: product.stock,
          isActive: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        }),
      ),
    ),
    increaseStock: jest.fn(),
    decreaseStock: jest.fn(),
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

  const categoryRepository = {
    findById: jest.fn(async () =>
      Result.ok<Category | null, RepositoryError>(
        Category.fromPersistence({
          id: CATEGORY_ID,
          name: 'Suplementos',
          isActive: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        }),
      ),
    ),
  } as unknown as CategoryRepository;

  const useCase = new CreateProductUseCase(
    new FakeUnitOfWork({
      productRepository,
      inventoryMovementRepository,
      userRepository,
    } as unknown as UnitOfWorkRepositories),
    categoryRepository,
  );

  return { useCase, productRepository, inventoryMovementRepository };
}

describe('CreateProductUseCase', () => {
  it('alta con stock 10: crea el producto y un movimiento IN de 10 en la misma transacción', async () => {
    const { useCase, productRepository, inventoryMovementRepository } =
      setup();

    const result = await useCase.execute(USER_ID, {
      categoryId: CATEGORY_ID,
      name: 'Proteina Whey 2 lb',
      price: 150_000,
      stock: 10,
    });

    expect(result.isSuccess()).toBe(true);
    expect(result.getValue().stock).toBe(10);
    expect(productRepository.create).toHaveBeenCalledTimes(1);
    expect(inventoryMovementRepository.create).toHaveBeenCalledTimes(1);

    const movement = inventoryMovementRepository.create.mock
      .calls[0][0] as InventoryMovement;
    expect(movement.type).toBe(InventoryMovementTypeEnum.IN);
    expect(movement.quantity).toBe(10);
    expect(movement.productId).toBe(PRODUCT_ID);
    expect(movement.userId).toBe(USER_ID);
  });

  it('alta sin stock: stock 0 y ningún movimiento', async () => {
    const { useCase, inventoryMovementRepository } = setup();

    const result = await useCase.execute(USER_ID, {
      categoryId: CATEGORY_ID,
      name: 'Guantes (M)',
      price: 40_000,
    });

    expect(result.isSuccess()).toBe(true);
    expect(result.getValue().stock).toBe(0);
    expect(inventoryMovementRepository.create).not.toHaveBeenCalled();
  });

  it('si falla el registro del movimiento inicial, el alta falla (rollback)', async () => {
    const { useCase, inventoryMovementRepository } = setup();
    inventoryMovementRepository.create.mockResolvedValueOnce(
      Result.fail(RepositoryError.unavailable()),
    );

    const result = await useCase.execute(USER_ID, {
      categoryId: CATEGORY_ID,
      name: 'Proteina Whey 2 lb',
      price: 150_000,
      stock: 10,
    });

    expect(result.isFailure()).toBe(true);
  });
});

describe('CreateProductSchema', () => {
  const base = {
    categoryId: CATEGORY_ID,
    name: 'Proteina Whey',
    price: 150_000,
  };

  it('stock es opcional y por defecto 0', () => {
    const parsed = CreateProductSchema.parse(base);
    expect(parsed.stock).toBe(0);
  });

  it('acepta stock 0 y rechaza negativos o decimales', () => {
    expect(CreateProductSchema.safeParse({ ...base, stock: 0 }).success).toBe(
      true,
    );
    expect(CreateProductSchema.safeParse({ ...base, stock: -1 }).success).toBe(
      false,
    );
    expect(
      CreateProductSchema.safeParse({ ...base, stock: 1.5 }).success,
    ).toBe(false);
  });
});
