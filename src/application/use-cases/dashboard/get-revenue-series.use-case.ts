import { ApplicationError } from 'src/application/errors/application.error';
import { fromRepositoryError } from 'src/application/errors/error.mapper';
import { DashboardRepository } from 'src/domain/repositories/dashboard.repository';
import { bucketKeys } from 'src/shared/dashboard-period';
import { Result } from 'src/shared/result';
import { periodOutput, resolveRange } from './dashboard-range';
import { DashboardSeriesInput } from './dtos/dashboard.input';
import { RevenueSeriesOutput } from './dtos/revenue-series.output';

/**
 * Serie temporal de ingresos: dinero COBRADO (pagos) vs. FACTURADO (ventas),
 * agrupado por día, semana o mes de Bogotá. Los buckets sin datos se rellenan
 * con 0 para que la gráfica sea continua.
 */
export class GetRevenueSeriesUseCase {
  constructor(private readonly _repository: DashboardRepository) {}

  async execute(
    input: DashboardSeriesInput,
  ): Promise<Result<RevenueSeriesOutput, ApplicationError>> {
    const rangeResult = resolveRange(input, input.granularity);
    if (rangeResult.isFailure()) {
      return Result.fail(rangeResult.getError());
    }
    const range = rangeResult.getValue();

    const rowsResult = await this._repository.getRevenueSeries(
      range,
      input.granularity,
    );
    if (rowsResult.isFailure()) {
      return Result.fail(fromRepositoryError(rowsResult.getError()));
    }

    const byBucket = new Map(
      rowsResult.getValue().map((row) => [row.bucket, row]),
    );
    const points = bucketKeys(range, input.granularity).map((date) => {
      const row = byBucket.get(date);

      return {
        date,
        payments: row?.payments ?? 0,
        salesTotal: row?.salesTotal ?? 0,
        salesCount: row?.salesCount ?? 0,
      };
    });

    const totals = points.reduce(
      (accumulator, point) => ({
        payments: accumulator.payments + point.payments,
        salesTotal: accumulator.salesTotal + point.salesTotal,
        salesCount: accumulator.salesCount + point.salesCount,
      }),
      { payments: 0, salesTotal: 0, salesCount: 0 },
    );

    return Result.ok({
      period: periodOutput(range),
      granularity: input.granularity,
      points,
      totals,
    });
  }
}
