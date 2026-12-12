import { ApplicationError } from 'src/application/errors/application.error';
import { fromRepositoryError } from 'src/application/errors/error.mapper';
import { DashboardRepository } from 'src/domain/repositories/dashboard.repository';
import { Result } from 'src/shared/result';
import { periodOutput, resolveRange } from './dashboard-range';
import { DashboardTopProductsInput } from './dtos/dashboard.input';
import { TopProductsOutput } from './dtos/top-products.output';

/** Productos más vendidos (unidades) en el periodo. Solo ventas no anuladas. */
export class GetTopProductsUseCase {
  constructor(private readonly _repository: DashboardRepository) {}

  async execute(
    input: DashboardTopProductsInput,
  ): Promise<Result<TopProductsOutput, ApplicationError>> {
    const rangeResult = resolveRange(input);
    if (rangeResult.isFailure()) {
      return Result.fail(rangeResult.getError());
    }
    const range = rangeResult.getValue();

    const itemsResult = await this._repository.getTopProducts(
      range,
      input.limit,
    );
    if (itemsResult.isFailure()) {
      return Result.fail(fromRepositoryError(itemsResult.getError()));
    }

    return Result.ok({
      period: periodOutput(range),
      limit: input.limit,
      items: itemsResult.getValue(),
    });
  }
}
