import { ApplicationError } from 'src/application/errors/application.error';
import { Result } from 'src/shared/result';
import { ProductRepository } from 'src/domain/repositories/product.repository';
import { CreateProductOutput } from './dtos/create-product.output';
import { ProductMapper } from 'src/application/mappers/product.mapper';
import { fromRepositoryError } from 'src/application/errors/error.mapper';

export class FindByIdProductUseCase {
  constructor(private readonly productRepository: ProductRepository) {}

  async execute(
    id: string,
  ): Promise<Result<CreateProductOutput, ApplicationError>> {
    const result = await this.productRepository.findById(id);

    if (result.isFailure()) {
      return Result.fail(fromRepositoryError(result.getError()));
    }

    const product = result.getValue();

    if (product === null) {
      return Result.fail(ApplicationError.notFound('Producto no encontrado.'));
    }

    return Result.ok(ProductMapper.toResponseDTO(product));
  }
}
