import { ApplicationError } from 'src/application/errors/application.error';
import { fromRepositoryError } from 'src/application/errors/error.mapper';
import { DashboardRepository } from 'src/domain/repositories/dashboard.repository';
import { Result } from 'src/shared/result';
import {
  DashboardRangeInput,
  periodOutput,
  resolveRange,
} from './dashboard-range';
import { SalesByCategoryOutput } from './dtos/sales-by-category.output';

/** Ventas de productos por categoría en el periodo (gráfica de torta/barras). */
export class GetSalesByCategoryUseCase {
  constructor(private readonly _repository: DashboardRepository) {}

  async execute(
    input: DashboardRangeInput,
  ): Promise<Result<SalesByCategoryOutput, ApplicationError>> {
    const rangeResult = resolveRange(input);
    if (rangeResult.isFailure()) {
      return Result.fail(rangeResult.getError());
    }
    const range = rangeResult.getValue();

    const itemsResult = await this._repository.getSalesByCategory(range);
    if (itemsResult.isFailure()) {
      return Result.fail(fromRepositoryError(itemsResult.getError()));
    }

    return Result.ok({
      period: periodOutput(range),
      items: itemsResult.getValue(),
    });
  }
}
