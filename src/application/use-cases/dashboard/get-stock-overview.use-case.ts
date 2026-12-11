import { ApplicationError } from 'src/application/errors/application.error';
import { fromRepositoryError } from 'src/application/errors/error.mapper';
import { DashboardRepository } from 'src/domain/repositories/dashboard.repository';
import { Result } from 'src/shared/result';
import { DashboardStockInput } from './dtos/dashboard.input';
import { StockOverviewOutput } from './dtos/stock-overview.output';

/**
 * Foto actual del inventario: agotados, stock bajo y valor total. No usa
 * periodo porque el stock es un estado, no un flujo.
 */
export class GetStockOverviewUseCase {
  constructor(private readonly _repository: DashboardRepository) {}

  async execute(
    input: DashboardStockInput,
  ): Promise<Result<StockOverviewOutput, ApplicationError>> {
    const overviewResult = await this._repository.getStockOverview(
      input.threshold,
      input.limit,
    );
    if (overviewResult.isFailure()) {
      return Result.fail(fromRepositoryError(overviewResult.getError()));
    }

    const overview = overviewResult.getValue();

    return Result.ok({
      threshold: input.threshold,
      totalProducts: overview.totalProducts,
      activeProducts: overview.activeProducts,
      outOfStockCount: overview.outOfStockProducts,
      lowStockCount: overview.lowStockProducts,
      inventoryValue: overview.inventoryValue,
      lowStock: overview.lowStock,
    });
  }
}
