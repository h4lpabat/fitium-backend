import { DashboardErrorCode } from 'src/application/errors/dashboard-error-codes';
import { RepositoryError } from 'src/domain/errors/repository.error';
import {
  DashboardRepository,
  DashboardRevenueBucket,
} from 'src/domain/repositories/dashboard.repository';
import { Result } from 'src/shared/result';
import { GetRevenueSeriesUseCase } from './get-revenue-series.use-case';

const RANGE = {
  // 1, 2 y 3 de noviembre de 2026 en Bogotá.
  startDate: new Date('2026-11-01T05:00:00.000Z'),
  endDate: new Date('2026-11-04T04:59:59.999Z'),
};

function setup(rows: Result<DashboardRevenueBucket[], RepositoryError>) {
  const repository = {
    getRevenueSeries: jest.fn().mockResolvedValue(rows),
  };

  return {
    repository,
    useCase: new GetRevenueSeriesUseCase(
      repository as unknown as DashboardRepository,
    ),
  };
}

describe('GetRevenueSeriesUseCase', () => {
  it('rellena con 0 los días sin datos y calcula los totales', async () => {
    const { useCase, repository } = setup(
      Result.ok<DashboardRevenueBucket[], RepositoryError>([
        {
          bucket: '2026-11-02',
          payments: 1_000,
          salesTotal: 2_000,
          salesCount: 1,
        },
      ]),
    );

    const result = await useCase.execute({ ...RANGE, granularity: 'day' });

    expect(repository.getRevenueSeries).toHaveBeenCalledWith(
      {
        start: RANGE.startDate,
        end: RANGE.endDate,
      },
      'day',
    );
    expect(result.isSuccess()).toBe(true);
    expect(result.getValue()).toMatchObject({
      period: { startDate: '2026-11-01', endDate: '2026-11-03' },
      granularity: 'day',
      points: [
        { date: '2026-11-01', payments: 0, salesTotal: 0, salesCount: 0 },
        {
          date: '2026-11-02',
          payments: 1_000,
          salesTotal: 2_000,
          salesCount: 1,
        },
        { date: '2026-11-03', payments: 0, salesTotal: 0, salesCount: 0 },
      ],
      totals: { payments: 1_000, salesTotal: 2_000, salesCount: 1 },
    });
  });

  it('propaga el fallo del repositorio', async () => {
    const { useCase } = setup(
      Result.fail<DashboardRevenueBucket[], RepositoryError>(
        RepositoryError.timeout(),
      ),
    );

    const result = await useCase.execute({ ...RANGE, granularity: 'day' });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().kind).toBe('INFRASTRUCTURE');
  });

  it('rejects a day series longer than 366 days without querying the repository', async () => {
    const { useCase, repository } = setup(
      Result.ok<DashboardRevenueBucket[], RepositoryError>([]),
    );

    const result = await useCase.execute({
      startDate: new Date('2024-01-01T05:00:00.000Z'),
      endDate: new Date('2025-01-02T04:59:59.999Z'),
      granularity: 'day',
    });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().code).toBe(DashboardErrorCode.RANGE_TOO_LONG);
    expect(repository.getRevenueSeries).not.toHaveBeenCalled();
  });

  it('accepts the same range grouped by month', async () => {
    const { useCase } = setup(
      Result.ok<DashboardRevenueBucket[], RepositoryError>([]),
    );

    const result = await useCase.execute({
      startDate: new Date('2024-01-01T05:00:00.000Z'),
      endDate: new Date('2025-01-02T04:59:59.999Z'),
      granularity: 'month',
    });

    expect(result.isSuccess()).toBe(true);
    expect(result.getValue().points).toHaveLength(13);
  });
});
