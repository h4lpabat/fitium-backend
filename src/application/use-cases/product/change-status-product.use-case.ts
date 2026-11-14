import { ApplicationError } from 'src/application/errors/application.error';
import { ProductMapper } from 'src/application/mappers/product.mapper';
import { ProductRepository } from 'src/domain/repositories/product.repository';
import { Result } from 'src/shared/result';
import { CreateProductOutput } from './dtos/create-product.output';

export class ChangeStatusProductUseCase {
  constructor(private readonly productRepository: ProductRepository) {}

  async execute(
    id: string,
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

    if (updateProduct.isActive) {
      const result = updateProduct.deactivate();

      if (result.isFailure()) {
        return Result.fail(
          ApplicationError.conflict(result.getError().message),
        );
      }

      updateProduct = result.getValue();
    } else {
      {
        const result = updateProduct.activate();

        if (result.isFailure()) {
          return Result.fail(
            ApplicationError.conflict(result.getError().message),
          );
        }

        updateProduct = result.getValue();
      }
    }

    const updated = await this.productRepository.changeStatus(updateProduct);

    if (updated.isFailure()) {
      return Result.fail(
        ApplicationError.infrastructure(updated.getError().message),
      );
    }

    return Result.ok(ProductMapper.toResponseDTO(updated.getValue()));
  }
}
