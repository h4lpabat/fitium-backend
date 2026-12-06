import { UpdateProductSchema } from 'src/api/dtos/product/create-product.request';
import { Product } from 'src/domain/entities/product.entity';
import { RepositoryError } from 'src/domain/errors/repository.error';
import { CategoryRepository } from 'src/domain/repositories/category.repository';
import { ProductRepository } from 'src/domain/repositories/product.repository';
import { Result } from 'src/shared/result';
import { UpdateProductUseCase } from './update-product.use-case';

const PRODUCT_ID = '11111111-1111-4111-8111-111111111111';
const CATEGORY_ID = '33333333-3333-4333-8333-333333333333';

describe('UpdateProductUseCase', () => {
  it('no modifica el stock aunque el cliente lo envíe', async () => {
    const product = Product.fromPersistence({
      id: PRODUCT_ID,
      categoryId: CATEGORY_ID,
      name: 'Proteina Whey',
      price: 150_000,
      stock: 20,
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const productRepository = {
      findById: jest.fn(async () =>
        Result.ok<Product | null, RepositoryError>(product),
      ),
      update: jest.fn(async (p: Product) =>
        Result.ok<Product, RepositoryError>(p),
      ),
      increaseStock: jest.fn(),
      decreaseStock: jest.fn(),
    };

    const useCase = new UpdateProductUseCase(
      productRepository as unknown as ProductRepository,
      {} as CategoryRepository,
    );

    // El body pasa por el schema del controlador: `stock` se descarta.
    const body = UpdateProductSchema.parse({
      name: 'Proteina Iso',
      stock: 999,
    });
    expect(body).not.toHaveProperty('stock');

    const result = await useCase.execute(PRODUCT_ID, body);

    expect(result.isSuccess()).toBe(true);
    const sent = productRepository.update.mock.calls[0][0];
    expect(sent.name).toBe('Proteina Iso');
    expect(sent.stock).toBe(20);
    expect(productRepository.increaseStock).not.toHaveBeenCalled();
    expect(productRepository.decreaseStock).not.toHaveBeenCalled();
  });
});
