import { Product } from 'src/domain/entities/product.entity';
import { Prisma } from 'src/generated/prisma/client';
import { PrismaService } from 'src/prisma/prisma.service';
import { PrismaProductRepository } from './prisma-product.repository';

const PRODUCT_ID = '11111111-1111-4111-8111-111111111111';
const CATEGORY_ID = '33333333-3333-4333-8333-333333333333';

function record(stock: number) {
  return {
    id: PRODUCT_ID,
    categoryId: CATEGORY_ID,
    name: 'Proteina Whey',
    price: 150_000,
    stock,
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

function setup() {
  const delegate = {
    update: jest.fn(),
    updateMany: jest.fn(),
  };
  const $queryRaw = jest.fn();
  const prisma = { product: delegate, $queryRaw } as unknown as PrismaService;

  return {
    repository: new PrismaProductRepository(prisma),
    delegate,
    $queryRaw,
  };
}

/** Reconstruye el SQL de una llamada con plantilla etiquetada. */
function sqlOf(call: unknown[]): { text: string; values: unknown[] } {
  const [strings, ...values] = call as [TemplateStringsArray, ...unknown[]];
  const text = strings.join('?').replace(/\s+/g, ' ');
  return { text, values };
}

describe('PrismaProductRepository (operaciones de stock)', () => {
  it('update() no escribe stock (evita lost update)', async () => {
    const { repository, delegate } = setup();
    delegate.update.mockResolvedValue(record(20));

    const product = Product.fromPersistence(record(7));
    await repository.update(product);

    const args = delegate.update.mock.calls[0][0];
    expect(args.data).toEqual({
      name: 'Proteina Whey',
      price: 150_000,
      categoryId: CATEGORY_ID,
    });
    expect(args.data).not.toHaveProperty('stock');
  });

  it('increaseStock usa increment atómico', async () => {
    const { repository, delegate } = setup();
    delegate.update.mockResolvedValue(record(25));

    const result = await repository.increaseStock(PRODUCT_ID, 5);

    expect(result.isSuccess()).toBe(true);
    expect(delegate.update).toHaveBeenCalledWith({
      where: { id: PRODUCT_ID },
      data: { stock: { increment: 5 } },
    });
  });

  it('increaseStock traduce P2025 a NOT_FOUND', async () => {
    const { repository, delegate } = setup();
    delegate.update.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('No record', {
        code: 'P2025',
        clientVersion: 'test',
      }),
    );

    const result = await repository.increaseStock(PRODUCT_ID, 5);

    expect(result.isFailure()).toBe(true);
    expect(result.getError().code).toBe('NOT_FOUND');
  });

  it('decreaseStock usa updateMany condicionado por stock >= n', async () => {
    const { repository, delegate } = setup();
    delegate.updateMany.mockResolvedValue({ count: 1 });

    const result = await repository.decreaseStock(PRODUCT_ID, 5);

    expect(result.isSuccess()).toBe(true);
    expect(delegate.updateMany).toHaveBeenCalledWith({
      where: { id: PRODUCT_ID, stock: { gte: 5 } },
      data: { stock: { decrement: 5 } },
    });
  });

  it('decreaseStock con count 0 devuelve INSUFFICIENT_STOCK', async () => {
    const { repository, delegate } = setup();
    delegate.updateMany.mockResolvedValue({ count: 0 });

    const result = await repository.decreaseStock(PRODUCT_ID, 30);

    expect(result.isFailure()).toBe(true);
    expect(result.getError().code).toBe('INSUFFICIENT_STOCK');
  });

  it.each([0, -3, 1.5])(
    'rechaza cantidades no válidas (%p) sin tocar la BD',
    async (quantity) => {
      const { repository, delegate } = setup();

      const inc = await repository.increaseStock(PRODUCT_ID, quantity);
      const dec = await repository.decreaseStock(PRODUCT_ID, quantity);

      expect(inc.getError().code).toBe('VALIDATION');
      expect(dec.getError().code).toBe('VALIDATION');
      expect(delegate.update).not.toHaveBeenCalled();
      expect(delegate.updateMany).not.toHaveBeenCalled();
    },
  );
});

describe('PrismaProductRepository.findByIdForUpdate (lectura con bloqueo de fila)', () => {
  it('bloquea la fila con FOR NO KEY UPDATE y pasa el id como parámetro', async () => {
    const { repository, $queryRaw } = setup();
    $queryRaw.mockResolvedValue([record(11)]);

    await repository.findByIdForUpdate(PRODUCT_ID);

    expect($queryRaw).toHaveBeenCalledTimes(1);
    const { text, values } = sqlOf($queryRaw.mock.calls[0]);
    expect(text).toContain('FROM "products"');
    expect(text).toContain('WHERE "id" = ?::uuid');
    expect(text).toContain('FOR NO KEY UPDATE');
    // Parametrizado: el id NO está concatenado en el texto SQL.
    expect(text).not.toContain(PRODUCT_ID);
    expect(values).toEqual([PRODUCT_ID]);
  });

  it('selecciona las columnas con los nombres del modelo (snake_case -> camelCase)', async () => {
    const { repository, $queryRaw } = setup();
    $queryRaw.mockResolvedValue([record(11)]);

    await repository.findByIdForUpdate(PRODUCT_ID);

    const { text } = sqlOf($queryRaw.mock.calls[0]);
    expect(text).toContain('"category_id" AS "categoryId"');
    expect(text).toContain('"is_active" AS "isActive"');
    expect(text).toContain('"created_at" AS "createdAt"');
    expect(text).toContain('"updated_at" AS "updatedAt"');
    expect(text).toContain('"stock"');
    expect(text).toContain('"price"');
    expect(text).toContain('"name"');
  });

  it('mapea la fila bloqueada a la entidad de dominio', async () => {
    const { repository, $queryRaw } = setup();
    $queryRaw.mockResolvedValue([record(11)]);

    const result = await repository.findByIdForUpdate(PRODUCT_ID);

    expect(result.isSuccess()).toBe(true);
    const product = result.getValue() as Product;
    expect(product).toBeInstanceOf(Product);
    expect(product.id).toBe(PRODUCT_ID);
    expect(product.categoryId).toBe(CATEGORY_ID);
    expect(product.stock).toBe(11);
    expect(product.price).toBe(150_000);
    expect(product.isActive).toBe(true);
  });

  it('normaliza el id (trim + minúsculas) antes de consultar', async () => {
    const { repository, $queryRaw } = setup();
    $queryRaw.mockResolvedValue([record(11)]);

    await repository.findByIdForUpdate(`  ${PRODUCT_ID.toUpperCase()}  `);

    expect(sqlOf($queryRaw.mock.calls[0]).values).toEqual([PRODUCT_ID]);
  });

  it('devuelve null si el producto no existe', async () => {
    const { repository, $queryRaw } = setup();
    $queryRaw.mockResolvedValue([]);

    const result = await repository.findByIdForUpdate(PRODUCT_ID);

    expect(result.isSuccess()).toBe(true);
    expect(result.getValue()).toBeNull();
  });

  it.each(['', 'no-es-un-uuid', "x'; DROP TABLE products; --"])(
    'id no válido (%p) -> VALIDATION sin tocar la BD (evita abortar la transacción)',
    async (id) => {
      const { repository, $queryRaw } = setup();

      const result = await repository.findByIdForUpdate(id);

      expect(result.isFailure()).toBe(true);
      expect(result.getError().code).toBe('VALIDATION');
      expect($queryRaw).not.toHaveBeenCalled();
    },
  );

  it('deadlock / conflicto de transacción (P2010 con SQLSTATE 40P01) -> UNAVAILABLE vía mapPrismaError', async () => {
    const { repository, $queryRaw } = setup();
    $queryRaw.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Raw query failed', {
        code: 'P2010',
        clientVersion: 'test',
        meta: { code: '40P01' },
      }),
    );

    const result = await repository.findByIdForUpdate(PRODUCT_ID);

    expect(result.isFailure()).toBe(true);
    expect(result.getError().code).toBe('UNAVAILABLE');
  });

  it('error inesperado de la BD -> UNKNOWN (no lanza)', async () => {
    const { repository, $queryRaw } = setup();
    $queryRaw.mockRejectedValue(new Error('boom'));

    const result = await repository.findByIdForUpdate(PRODUCT_ID);

    expect(result.isFailure()).toBe(true);
    expect(result.getError().code).toBe('UNKNOWN');
  });

  it('fila persistida corrupta -> UNKNOWN', async () => {
    const { repository, $queryRaw } = setup();
    const corruptPrice = {
      valueOf(): number {
        throw new Error('Decimal corrupto');
      },
    };
    $queryRaw.mockResolvedValue([{ ...record(11), price: corruptPrice }]);

    const result = await repository.findByIdForUpdate(PRODUCT_ID);

    expect(result.isFailure()).toBe(true);
    expect(result.getError().code).toBe('UNKNOWN');
  });
});
