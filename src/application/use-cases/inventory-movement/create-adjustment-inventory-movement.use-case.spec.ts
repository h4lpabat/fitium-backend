import { CreateAdjustmentInventoryMovementSchema } from 'src/api/dtos/inventory-movement/create-inventory-movement.request';
import { InventoryErrorCode } from 'src/application/errors/inventory-error-codes';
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
import { CreateAdjustmentInventoryMovementUseCase } from './create-adjustment-inventory-movement.use-case';

const PRODUCT_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const CATEGORY_ID = '33333333-3333-4333-8333-333333333333';
const MOVEMENT_ID = '44444444-4444-4444-8444-444444444444';
/** Stock que devolvería una lectura SIN bloqueo (obsoleta). */
const STALE_UNLOCKED_STOCK = 999;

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
 *
 * `findByIdForUpdate` devuelve el stock "bloqueado" (`state.stock`);
 * `findById` (lectura sin bloqueo) devuelve un valor distinto a propósito
 * para detectar si el caso de uso calcula el delta con una lectura obsoleta.
 * `trace` registra el orden de las llamadas respecto a la transacción.
 */
function makeProductRepository(stock: number | null, trace: string[] = []) {
  const state = { stock: stock ?? 0 };

  return {
    state,
    findById: jest.fn(async () =>
      Result.ok<Product | null, RepositoryError>(
        stock === null ? null : makeProduct(STALE_UNLOCKED_STOCK),
      ),
    ),
    findByIdForUpdate: jest.fn(async (_id: string) => {
      trace.push('findByIdForUpdate');
      return Result.ok<Product | null, RepositoryError>(
        stock === null ? null : makeProduct(state.stock),
      );
    }),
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
  constructor(
    private readonly repos: UnitOfWorkRepositories,
    private readonly trace: string[] = [],
  ) {
    super();
  }

  async execute<T>(
    work: (repos: UnitOfWorkRepositories) => Promise<T>,
  ): Promise<Result<T, Error>> {
    this.trace.push('tx:begin');
    try {
      return Result.ok(await work(this.repos));
    } catch (error) {
      return Result.fail(error as Error);
    } finally {
      this.trace.push('tx:end');
    }
  }
}

function setup(stock: number | null) {
  const trace: string[] = [];
  const productRepository = makeProductRepository(stock, trace);
  const inventoryMovementRepository = makeMovementRepository();
  const userRepository = makeUserRepository();

  const unitOfWork = new FakeUnitOfWork(
    {
      productRepository,
      inventoryMovementRepository,
      userRepository,
    } as unknown as UnitOfWorkRepositories,
    trace,
  );

  const logger = new FakeAppLogger();

  return {
    useCase: new CreateAdjustmentInventoryMovementUseCase(unitOfWork, logger),
    logger,
    productRepository,
    inventoryMovementRepository,
    trace,
  };
}

describe('CreateAdjustmentInventoryMovementUseCase', () => {
  it('fija el stock en 25 desde 20: aplica delta +5 y registra ADJUSTMENT +5', async () => {
    const { useCase, productRepository, inventoryMovementRepository } =
      setup(20);

    const result = await useCase.execute(USER_ID, {
      productId: PRODUCT_ID,
      targetStock: 25,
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

  it('fija el stock en 8 desde 10: aplica delta -2 y registra ADJUSTMENT -2', async () => {
    const { useCase, productRepository, inventoryMovementRepository } =
      setup(10);

    const result = await useCase.execute(USER_ID, {
      productId: PRODUCT_ID,
      targetStock: 8,
    });

    expect(result.isSuccess()).toBe(true);
    expect(productRepository.decreaseStock).toHaveBeenCalledWith(PRODUCT_ID, 2);
    expect(productRepository.increaseStock).not.toHaveBeenCalled();
    expect(productRepository.state.stock).toBe(8);

    const movement = inventoryMovementRepository.create.mock
      .calls[0][0] as InventoryMovement;
    expect(movement.quantity).toBe(-2);
    expect(result.getValue().quantity).toBe(-2);
  });

  it('permite fijar el stock en 0: registra el delta negativo completo', async () => {
    const { useCase, productRepository, inventoryMovementRepository } =
      setup(20);

    const result = await useCase.execute(USER_ID, {
      productId: PRODUCT_ID,
      targetStock: 0,
    });

    expect(result.isSuccess()).toBe(true);
    expect(productRepository.decreaseStock).toHaveBeenCalledWith(
      PRODUCT_ID,
      20,
    );
    expect(productRepository.state.stock).toBe(0);

    const movement = inventoryMovementRepository.create.mock
      .calls[0][0] as InventoryMovement;
    expect(movement.quantity).toBe(-20);
  });

  it('objetivo igual al stock actual: VALIDATION y sin movimiento', async () => {
    const { useCase, productRepository, inventoryMovementRepository } =
      setup(20);

    const result = await useCase.execute(USER_ID, {
      productId: PRODUCT_ID,
      targetStock: 20,
    });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().kind).toBe('VALIDATION');
    expect(result.getError().code).toBe(InventoryErrorCode.STOCK_UNCHANGED);
    expect(productRepository.increaseStock).not.toHaveBeenCalled();
    expect(productRepository.decreaseStock).not.toHaveBeenCalled();
    expect(inventoryMovementRepository.create).not.toHaveBeenCalled();
  });

  it('objetivo negativo: VALIDATION y sin movimiento', async () => {
    const { useCase, productRepository, inventoryMovementRepository } =
      setup(20);

    const result = await useCase.execute(USER_ID, {
      productId: PRODUCT_ID,
      targetStock: -1,
    });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().kind).toBe('VALIDATION');
    expect(productRepository.increaseStock).not.toHaveBeenCalled();
    expect(productRepository.decreaseStock).not.toHaveBeenCalled();
    expect(inventoryMovementRepository.create).not.toHaveBeenCalled();
  });

  it('el repositorio es la autoridad: el delta calculado puede fallar por concurrencia', async () => {
    const { useCase, productRepository, inventoryMovementRepository } =
      setup(50);
    // Otro proceso vendió entre la lectura y la escritura.
    productRepository.decreaseStock.mockResolvedValueOnce(
      Result.fail(RepositoryError.insufficientStock()),
    );

    const result = await useCase.execute(USER_ID, {
      productId: PRODUCT_ID,
      targetStock: 20,
    });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().kind).toBe('CONFLICT');
    expect(inventoryMovementRepository.create).not.toHaveBeenCalled();
  });

  it('calcula el delta con el stock de la lectura BLOQUEADA, no con una lectura sin bloqueo', async () => {
    // Conteo físico = 10; la fila bloqueada tiene 11 (p. ej. una entrada
    // confirmada justo antes). Una lectura sin bloqueo diría 999.
    const { useCase, productRepository, inventoryMovementRepository } =
      setup(11);

    const result = await useCase.execute(USER_ID, {
      productId: PRODUCT_ID,
      targetStock: 10,
    });

    expect(result.isSuccess()).toBe(true);
    expect(productRepository.findByIdForUpdate).toHaveBeenCalledWith(
      PRODUCT_ID,
    );
    expect(productRepository.findById).not.toHaveBeenCalled();
    expect(productRepository.decreaseStock).toHaveBeenCalledWith(PRODUCT_ID, 1);
    expect(productRepository.state.stock).toBe(10);

    const movement = inventoryMovementRepository.create.mock
      .calls[0][0] as InventoryMovement;
    expect(movement.quantity).toBe(-1);
  });

  it('la lectura bloqueante ocurre DENTRO de la transacción', async () => {
    const { useCase, trace } = setup(20);

    await useCase.execute(USER_ID, { productId: PRODUCT_ID, targetStock: 25 });

    expect(trace).toEqual(['tx:begin', 'findByIdForUpdate', 'tx:end']);
  });

  it('stock bloqueado igual al objetivo: STOCK_UNCHANGED (sin mirar lecturas sin bloqueo)', async () => {
    const { useCase, productRepository, inventoryMovementRepository } =
      setup(7);

    const result = await useCase.execute(USER_ID, {
      productId: PRODUCT_ID,
      targetStock: 7,
    });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().code).toBe(InventoryErrorCode.STOCK_UNCHANGED);
    expect(productRepository.increaseStock).not.toHaveBeenCalled();
    expect(productRepository.decreaseStock).not.toHaveBeenCalled();
    expect(inventoryMovementRepository.create).not.toHaveBeenCalled();
  });

  it('fallo de la lectura bloqueante: se propaga y no toca stock', async () => {
    const { useCase, productRepository, inventoryMovementRepository } =
      setup(20);
    productRepository.findByIdForUpdate.mockResolvedValueOnce(
      Result.fail(RepositoryError.unavailable()),
    );

    const result = await useCase.execute(USER_ID, {
      productId: PRODUCT_ID,
      targetStock: 25,
    });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().kind).toBe('INFRASTRUCTURE');
    expect(productRepository.increaseStock).not.toHaveBeenCalled();
    expect(inventoryMovementRepository.create).not.toHaveBeenCalled();
  });

  it('producto inexistente -> NOT_FOUND sin tocar stock', async () => {
    const { useCase, productRepository, inventoryMovementRepository } =
      setup(null);

    const result = await useCase.execute(USER_ID, {
      productId: PRODUCT_ID,
      targetStock: 8,
    });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().kind).toBe('NOT_FOUND');
    expect(productRepository.findByIdForUpdate).toHaveBeenCalledWith(
      PRODUCT_ID,
    );
    expect(productRepository.decreaseStock).not.toHaveBeenCalled();
    expect(productRepository.increaseStock).not.toHaveBeenCalled();
    expect(inventoryMovementRepository.create).not.toHaveBeenCalled();
  });
});

describe('CreateAdjustmentInventoryMovementUseCase (logs)', () => {
  it('logger roto tras el commit: la operación igual responde éxito (sin 500 ni reintento duplicado)', async () => {
    const { useCase, logger } = setup(20);
    logger.breakWith(new Error('logger roto'));

    const result = await useCase.execute(USER_ID, {
      productId: PRODUCT_ID,
      targetStock: 25,
    });

    expect(result.isSuccess()).toBe(true);
    expect(logger.events()).toEqual(['inventory.adjustment.registered']);
  });

  it('ajuste al alza: info inventory.adjustment.registered con delta, stock leído y objetivo', async () => {
    const { useCase, logger } = setup(20);

    await useCase.execute(USER_ID, { productId: PRODUCT_ID, targetStock: 25 });

    expect(logger.entries).toEqual([
      {
        level: 'info',
        event: 'inventory.adjustment.registered',
        data: {
          movementId: MOVEMENT_ID,
          productId: PRODUCT_ID,
          delta: 5,
          observedStock: 20,
          targetStock: 25,
        },
        error: undefined,
      },
    ]);
  });

  it('ajuste a la baja (merma): también info, con delta negativo', async () => {
    const { useCase, logger } = setup(10);

    await useCase.execute(USER_ID, { productId: PRODUCT_ID, targetStock: 8 });

    expect(logger.entries).toEqual([
      {
        level: 'info',
        event: 'inventory.adjustment.registered',
        data: {
          movementId: MOVEMENT_ID,
          productId: PRODUCT_ID,
          delta: -2,
          observedStock: 10,
          targetStock: 8,
        },
        error: undefined,
      },
    ]);
  });

  it('observedStock es el stock BLOQUEADO (exacto), no una lectura sin bloqueo', async () => {
    const { useCase, logger } = setup(11);

    await useCase.execute(USER_ID, { productId: PRODUCT_ID, targetStock: 10 });

    expect(logger.find('inventory.adjustment.registered')?.data).toEqual({
      movementId: MOVEMENT_ID,
      productId: PRODUCT_ID,
      delta: -1,
      observedStock: 11,
      targetStock: 10,
    });
  });

  it('objetivo igual al stock (400): no registra nada', async () => {
    const { useCase, logger } = setup(20);

    await useCase.execute(USER_ID, { productId: PRODUCT_ID, targetStock: 20 });

    expect(logger.entries).toEqual([]);
  });

  it('producto inexistente (404): no registra nada', async () => {
    const { useCase, logger } = setup(null);

    await useCase.execute(USER_ID, { productId: PRODUCT_ID, targetStock: 8 });

    expect(logger.entries).toEqual([]);
  });

  it('stock insuficiente por concurrencia: warn inventory.adjustment.rejected y sin registered', async () => {
    const { useCase, logger, productRepository } = setup(50);
    productRepository.decreaseStock.mockResolvedValueOnce(
      Result.fail(RepositoryError.insufficientStock()),
    );

    await useCase.execute(USER_ID, { productId: PRODUCT_ID, targetStock: 20 });

    expect(logger.entries).toEqual([
      {
        level: 'warn',
        event: 'inventory.adjustment.rejected',
        data: {
          productId: PRODUCT_ID,
          targetStock: 20,
          code: InventoryErrorCode.INSUFFICIENT_STOCK,
        },
        error: undefined,
      },
    ]);
  });

  it('fallo de BD al guardar el movimiento (rollback): warn inventory.adjustment.failed y sin registered', async () => {
    const { useCase, logger, inventoryMovementRepository } = setup(20);
    inventoryMovementRepository.create.mockResolvedValueOnce(
      Result.fail(RepositoryError.unavailable()),
    );

    const result = await useCase.execute(USER_ID, {
      productId: PRODUCT_ID,
      targetStock: 25,
    });

    expect(logger.entries).toHaveLength(1);
    const entry = logger.entries[0];
    expect(entry.level).toBe('warn');
    expect(entry.event).toBe('inventory.adjustment.failed');
    expect(entry.data).toEqual({
      productId: PRODUCT_ID,
      targetStock: 25,
      code: result.getError().code,
    });
    expect(entry.error).toBeUndefined();
  });
});

describe('CreateAdjustmentInventoryMovementSchema', () => {
  it('acepta un stock objetivo de cero', () => {
    const parsed = CreateAdjustmentInventoryMovementSchema.safeParse({
      productId: PRODUCT_ID,
      targetStock: 0,
    });

    expect(parsed.success).toBe(true);
  });

  it('rechaza un stock objetivo negativo', () => {
    const parsed = CreateAdjustmentInventoryMovementSchema.safeParse({
      productId: PRODUCT_ID,
      targetStock: -1,
    });
    expect(parsed.success).toBe(false);
  });

  it('rechaza cantidades no enteras', () => {
    const parsed = CreateAdjustmentInventoryMovementSchema.safeParse({
      productId: PRODUCT_ID,
      targetStock: 1.5,
    });
    expect(parsed.success).toBe(false);
  });

  it('rechaza objetivos por encima del tope', () => {
    expect(
      CreateAdjustmentInventoryMovementSchema.safeParse({
        productId: PRODUCT_ID,
        targetStock: 1_000_001,
      }).success,
    ).toBe(false);
  });

  it('acepta objetivos positivos y exige targetStock en lugar de quantity', () => {
    expect(
      CreateAdjustmentInventoryMovementSchema.safeParse({
        productId: PRODUCT_ID,
        targetStock: 7,
      }).success,
    ).toBe(true);
    expect(
      CreateAdjustmentInventoryMovementSchema.safeParse({
        productId: PRODUCT_ID,
        quantity: 7,
      }).success,
    ).toBe(false);
  });
});
