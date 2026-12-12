import { DashboardErrorCode } from 'src/application/errors/dashboard-error-codes';
import { RepositoryError } from 'src/domain/errors/repository.error';
import {
  DashboardMembershipOverview,
  DashboardRepository,
} from 'src/domain/repositories/dashboard.repository';
import { Result } from 'src/shared/result';
import { GetMembershipsOverviewUseCase } from './get-memberships-overview.use-case';

const RANGE = {
  startDate: new Date('2026-11-01T05:00:00.000Z'),
  endDate: new Date('2026-12-01T04:59:59.999Z'),
};

function setup(overview: Result<DashboardMembershipOverview, RepositoryError>) {
  const repository = {
    getMembershipOverview: jest.fn().mockResolvedValue(overview),
  };

  return {
    repository,
    useCase: new GetMembershipsOverviewUseCase(
      repository as unknown as DashboardRepository,
    ),
  };
}

describe('GetMembershipsOverviewUseCase', () => {
  it('returns the KPIs with the period and the expiring window', async () => {
    const revenueByPlan = [
      { planId: 'm1', name: 'Mensual', count: 8, revenue: 800_000 },
    ];
    const { useCase, repository } = setup(
      Result.ok<DashboardMembershipOverview, RepositoryError>({
        activeCount: 42,
        expiringSoonCount: 6,
        newCount: 10,
        cancelledCount: 2,
        revenueByPlan,
      }),
    );

    const result = await useCase.execute({ ...RANGE, expiringDays: 7 });

    expect(repository.getMembershipOverview).toHaveBeenCalledWith(
      { start: RANGE.startDate, end: RANGE.endDate },
      7,
    );
    expect(result.getValue()).toEqual({
      period: { startDate: '2026-11-01', endDate: '2026-11-30' },
      activeCount: 42,
      expiringSoonCount: 6,
      expiringSoonDays: 7,
      newCount: 10,
      cancelledCount: 2,
      revenueByPlan,
    });
  });

  it('rejects an inverted range without querying', async () => {
    const { useCase, repository } = setup(
      Result.fail(RepositoryError.timeout()),
    );

    const result = await useCase.execute({
      startDate: RANGE.endDate,
      endDate: RANGE.startDate,
      expiringDays: 7,
    });

    expect(result.getError().code).toBe(DashboardErrorCode.INVALID_RANGE);
    expect(repository.getMembershipOverview).not.toHaveBeenCalled();
  });

  it('propagates a repository failure', async () => {
    const { useCase } = setup(
      Result.fail<DashboardMembershipOverview, RepositoryError>(
        RepositoryError.timeout(),
      ),
    );

    const result = await useCase.execute({ ...RANGE, expiringDays: 7 });

    expect(result.getError().kind).toBe('INFRASTRUCTURE');
  });
});
