import { ApplicationError } from 'src/application/errors/application.error';
import { ProductMapper } from 'src/application/mappers/product.mapper';
import { CategoryRepository } from 'src/domain/repositories/category.repository';
import { ProductRepository } from 'src/domain/repositories/product.repository';
import { Result } from 'src/shared/result';
import { UpdateProductInput } from './dtos/update-product.input';
import { CreateProductOutput } from './dtos/create-product.output';

export class UpdateProductUseCase {
  constructor(
    private readonly productRepository: ProductRepository,
    private readonly categoryRepository: CategoryRepository,
  ) {}

  async execute(
    id: string,
    input: UpdateProductInput,
  ): Promise<Result<CreateProductOutput, ApplicationError>> {
    const productResult = await this.productRepository.findById(id);

    if (productResult.isFailure()) {
      return Result.fail(
        ApplicationError.infrastructure(productResult.getError().message),
      );
    }

    const product = productResult.getValue();

    if (product === null) {
      return Result.fail(ApplicationError.notFound('Producto no encontrado'));
    }

    let updateProduct = product;

    if (input.categoryId !== undefined) {
      const categoryResult = await this.categoryRepository.findById(
        input.categoryId,
      );

      if (categoryResult.isFailure()) {
        return Result.fail(
          ApplicationError.infrastructure(categoryResult.getError().message),
        );
      }

      const category = categoryResult.getValue();

      if (category === null) {
        return Result.fail(
          ApplicationError.notFound('Categoria no encontrada'),
        );
      }

      const result = updateProduct.changeCategory(category.id);

      if (result.isFailure()) {
        return Result.fail(
          ApplicationError.validation(result.getError().message),
        );
      }

      updateProduct = result.getValue();
    }

    if (input.name !== undefined) {
      const result = updateProduct.changeName(input.name);

      if (result.isFailure()) {
        return Result.fail(
          ApplicationError.validation(result.getError().message),
        );
      }

      updateProduct = result.getValue();
    }

    if (input.price !== undefined) {
      const result = updateProduct.changePrice(input.price);

      if (result.isFailure()) {
        return Result.fail(
          ApplicationError.validation(result.getError().message),
        );
      }

      updateProduct = result.getValue();
    }

    if (input.stock !== undefined) {
      const result = updateProduct.changeStock(input.stock);

      if (result.isFailure()) {
        return Result.fail(
          ApplicationError.validation(result.getError().message),
        );
      }

      updateProduct = result.getValue();
    }

    const updated = await this.productRepository.update(updateProduct);

    if (updated.isFailure()) {
      return Result.fail(
        ApplicationError.infrastructure(updated.getError().message),
      );
    }

    return Result.ok(ProductMapper.toResponseDTO(updated.getValue()));
  }
}
