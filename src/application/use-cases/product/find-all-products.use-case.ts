import { ApplicationError } from 'src/application/errors/application.error';
import { Result } from 'src/shared/result';
import { ProductMapper } from 'src/application/mappers/product.mapper';
import { DetailProductOutput } from './dtos/detail-product.output';
import { FindAllProductsWithCategoryQuery } from 'src/infrastructure/persistence/queries/find-all-products-with-category.query';
import { fromRepositoryError } from 'src/application/errors/error.mapper';

export class FindAllProductsUseCase {
  constructor(
    private readonly productQueryService: FindAllProductsWithCategoryQuery,
  ) {}

  async execute(): Promise<Result<DetailProductOutput[], ApplicationError>> {
    const result = await this.productQueryService.execute();

    if (result.isFailure()) {
      return Result.fail(fromRepositoryError(result.getError()));
    }

    const products = result.getValue();

    return Result.ok(products);
  }
}
