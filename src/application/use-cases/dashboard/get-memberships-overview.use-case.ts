import { ApplicationError } from 'src/application/errors/application.error';
import { fromRepositoryError } from 'src/application/errors/error.mapper';
import { DashboardRepository } from 'src/domain/repositories/dashboard.repository';
import { Result } from 'src/shared/result';
import { periodOutput, resolveRange } from './dashboard-range';
import { DashboardMembershipsInput } from './dtos/dashboard.input';
import { MembershipsOverviewOutput } from './dtos/memberships-overview.output';

/**
 * Resumen del negocio de membresías: activas, próximas a vencer, nuevas y
 * canceladas en el periodo, e ingresos por plan vendido.
 */
export class GetMembershipsOverviewUseCase {
  constructor(private readonly _repository: DashboardRepository) {}

  async execute(
    input: DashboardMembershipsInput,
  ): Promise<Result<MembershipsOverviewOutput, ApplicationError>> {
    const rangeResult = resolveRange(input);
    if (rangeResult.isFailure()) {
      return Result.fail(rangeResult.getError());
    }
    const range = rangeResult.getValue();

    const overviewResult = await this._repository.getMembershipOverview(
      range,
      input.expiringDays,
    );
    if (overviewResult.isFailure()) {
      return Result.fail(fromRepositoryError(overviewResult.getError()));
    }

    const overview = overviewResult.getValue();

    return Result.ok({
      period: periodOutput(range),
      activeCount: overview.activeCount,
      expiringSoonCount: overview.expiringSoonCount,
      expiringSoonDays: input.expiringDays,
      newCount: overview.newCount,
      cancelledCount: overview.cancelledCount,
      revenueByPlan: overview.revenueByPlan,
    });
  }
}
