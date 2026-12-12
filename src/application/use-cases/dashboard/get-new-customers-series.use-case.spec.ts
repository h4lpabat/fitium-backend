import { DashboardErrorCode } from 'src/application/errors/dashboard-error-codes';
import { RepositoryError } from 'src/domain/errors/repository.error';
import {
  DashboardCustomerBucket,
  DashboardRepository,
} from 'src/domain/repositories/dashboard.repository';
import { Result } from 'src/shared/result';
import { GetNewCustomersSeriesUseCase } from './get-new-customers-series.use-case';

/** 2026-11-01 (Sunday) .. 2026-11-10 in Bogota. */
const RANGE = {
  startDate: new Date('2026-11-01T05:00:00.000Z'),
  endDate: new Date('2026-11-11T04:59:59.999Z'),
};

function setup(rows: Result<DashboardCustomerBucket[], RepositoryError>) {
  const repository = {
    getNewCustomersSeries: jest.fn().mockResolvedValue(rows),
  };

  return {
    repository,
    useCase: new GetNewCustomersSeriesUseCase(
      repository as unknown as DashboardRepository,
    ),
  };
}

describe('GetNewCustomersSeriesUseCase', () => {
  it('zero-fills weekly buckets starting on Monday and totals the counts', async () => {
    const { useCase, repository } = setup(
      Result.ok<DashboardCustomerBucket[], RepositoryError>([
        { bucket: '2026-11-02', count: 4 },
      ]),
    );

    const result = await useCase.execute({ ...RANGE, granularity: 'week' });

    expect(repository.getNewCustomersSeries).toHaveBeenCalledWith(
      { start: RANGE.startDate, end: RANGE.endDate },
      'week',
    );
    expect(result.getValue()).toEqual({
      period: { startDate: '2026-11-01', endDate: '2026-11-10' },
      granularity: 'week',
      total: 4,
      // The first bucket starts on the Monday before the period start.
      points: [
        { date: '2026-10-26', count: 0 },
        { date: '2026-11-02', count: 4 },
        { date: '2026-11-09', count: 0 },
      ],
    });
  });

  it('rejects a day series longer than 366 days without querying', async () => {
    const { useCase, repository } = setup(
      Result.ok<DashboardCustomerBucket[], RepositoryError>([]),
    );

    const result = await useCase.execute({
      startDate: new Date('2024-01-01T05:00:00.000Z'),
      endDate: new Date('2025-01-02T04:59:59.999Z'),
      granularity: 'day',
    });

    expect(result.getError().code).toBe(DashboardErrorCode.RANGE_TOO_LONG);
    expect(repository.getNewCustomersSeries).not.toHaveBeenCalled();
  });

  it('propagates a repository failure', async () => {
    const { useCase } = setup(
      Result.fail<DashboardCustomerBucket[], RepositoryError>(
        RepositoryError.timeout(),
      ),
    );

    const result = await useCase.execute({ ...RANGE, granularity: 'day' });

    expect(result.getError().kind).toBe('INFRASTRUCTURE');
  });
});
