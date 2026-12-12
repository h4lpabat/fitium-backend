import { ApplicationError } from 'src/application/errors/application.error';
import { fromRepositoryError } from 'src/application/errors/error.mapper';
import { DashboardRepository } from 'src/domain/repositories/dashboard.repository';
import { bucketKeys } from 'src/shared/dashboard-period';
import { Result } from 'src/shared/result';
import { periodOutput, resolveRange } from './dashboard-range';
import { DashboardSeriesInput } from './dtos/dashboard.input';
import { NewCustomersOutput } from './dtos/new-customers.output';

/**
 * Clientes nuevos por periodo. Los buckets sin registros se rellenan con 0:
 * es la métrica de crecimiento de la base de clientes.
 */
export class GetNewCustomersSeriesUseCase {
  constructor(private readonly _repository: DashboardRepository) {}

  async execute(
    input: DashboardSeriesInput,
  ): Promise<Result<NewCustomersOutput, ApplicationError>> {
    const rangeResult = resolveRange(input, input.granularity);
    if (rangeResult.isFailure()) {
      return Result.fail(rangeResult.getError());
    }
    const range = rangeResult.getValue();

    const rowsResult = await this._repository.getNewCustomersSeries(
      range,
      input.granularity,
    );
    if (rowsResult.isFailure()) {
      return Result.fail(fromRepositoryError(rowsResult.getError()));
    }

    const byBucket = new Map(
      rowsResult.getValue().map((row) => [row.bucket, row.count]),
    );
    const points = bucketKeys(range, input.granularity).map((date) => ({
      date,
      count: byBucket.get(date) ?? 0,
    }));
    const total = points.reduce((sum, point) => sum + point.count, 0);

    return Result.ok({
      period: periodOutput(range),
      granularity: input.granularity,
      total,
      points,
    });
  }
}
