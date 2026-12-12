import { ApplicationError } from 'src/application/errors/application.error';
import { fromRepositoryError } from 'src/application/errors/error.mapper';
import { DashboardRepository } from 'src/domain/repositories/dashboard.repository';
import { Result } from 'src/shared/result';
import {
  DashboardRangeInput,
  periodOutput,
  resolveRange,
} from './dashboard-range';
import { PaymentsByMethodOutput } from './dtos/payments-by-method.output';

/** Distribución de los pagos recibidos por método (efectivo/tarjeta/transferencia). */
export class GetPaymentsByMethodUseCase {
  constructor(private readonly _repository: DashboardRepository) {}

  async execute(
    input: DashboardRangeInput,
  ): Promise<Result<PaymentsByMethodOutput, ApplicationError>> {
    const rangeResult = resolveRange(input);
    if (rangeResult.isFailure()) {
      return Result.fail(rangeResult.getError());
    }
    const range = rangeResult.getValue();

    const breakdownResult = await this._repository.getPaymentsByMethod(range);
    if (breakdownResult.isFailure()) {
      return Result.fail(fromRepositoryError(breakdownResult.getError()));
    }

    const breakdown = breakdownResult.getValue();

    return Result.ok({
      period: periodOutput(range),
      total: breakdown.total,
      count: breakdown.count,
      methods: breakdown.byMethod.map((item) => ({
        method: item.method,
        amount: item.amount,
        count: item.count,
        percentage:
          breakdown.total > 0
            ? Math.round((item.amount / breakdown.total) * 10_000) / 100
            : 0,
      })),
    });
  }
}
