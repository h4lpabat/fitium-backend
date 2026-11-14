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
  const prisma = { product: delegate } as unknown as PrismaService;

  return { repository: new PrismaProductRepository(prisma), delegate };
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
