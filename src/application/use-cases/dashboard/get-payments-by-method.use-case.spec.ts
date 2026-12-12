import { DashboardErrorCode } from 'src/application/errors/dashboard-error-codes';
import { RepositoryError } from 'src/domain/errors/repository.error';
import {
  DashboardPaymentMethodBreakdown,
  DashboardRepository,
} from 'src/domain/repositories/dashboard.repository';
import { Result } from 'src/shared/result';
import { GetPaymentsByMethodUseCase } from './get-payments-by-method.use-case';

const RANGE = {
  startDate: new Date('2026-11-01T05:00:00.000Z'),
  endDate: new Date('2026-12-01T04:59:59.999Z'),
};

function setup(
  breakdown: Result<DashboardPaymentMethodBreakdown, RepositoryError>,
) {
  const repository = {
    getPaymentsByMethod: jest.fn().mockResolvedValue(breakdown),
  };

  return {
    repository,
    useCase: new GetPaymentsByMethodUseCase(
      repository as unknown as DashboardRepository,
    ),
  };
}

describe('GetPaymentsByMethodUseCase', () => {
  it('returns the three methods with percentages rounded to 2 decimals', async () => {
    const { useCase, repository } = setup(
      Result.ok<DashboardPaymentMethodBreakdown, RepositoryError>({
        total: 300_000,
        count: 6,
        byMethod: [
          { method: 'CASH', amount: 100_000, count: 2 },
          { method: 'CARD', amount: 0, count: 0 },
          { method: 'TRANSFER', amount: 200_000, count: 4 },
        ],
      }),
    );

    const result = await useCase.execute(RANGE);

    expect(repository.getPaymentsByMethod).toHaveBeenCalledWith({
      start: RANGE.startDate,
      end: RANGE.endDate,
    });
    expect(result.getValue()).toEqual({
      period: { startDate: '2026-11-01', endDate: '2026-11-30' },
      total: 300_000,
      count: 6,
      methods: [
        { method: 'CASH', amount: 100_000, count: 2, percentage: 33.33 },
        { method: 'CARD', amount: 0, count: 0, percentage: 0 },
        { method: 'TRANSFER', amount: 200_000, count: 4, percentage: 66.67 },
      ],
    });
  });

  it('percentages are 0 (not NaN) when nothing was collected', async () => {
    const { useCase } = setup(
      Result.ok<DashboardPaymentMethodBreakdown, RepositoryError>({
        total: 0,
        count: 0,
        byMethod: [
          { method: 'CASH', amount: 0, count: 0 },
          { method: 'CARD', amount: 0, count: 0 },
          { method: 'TRANSFER', amount: 0, count: 0 },
        ],
      }),
    );

    const result = await useCase.execute(RANGE);

    expect(
      result.getValue().methods.map((method) => method.percentage),
    ).toEqual([0, 0, 0]);
  });

  it('rejects an inverted range without querying', async () => {
    const { useCase, repository } = setup(
      Result.fail(RepositoryError.timeout()),
    );

    const result = await useCase.execute({
      startDate: RANGE.endDate,
      endDate: RANGE.startDate,
    });

    expect(result.getError().code).toBe(DashboardErrorCode.INVALID_RANGE);
    expect(repository.getPaymentsByMethod).not.toHaveBeenCalled();
  });

  it('propagates a repository failure', async () => {
    const { useCase } = setup(
      Result.fail<DashboardPaymentMethodBreakdown, RepositoryError>(
        RepositoryError.timeout(),
      ),
    );

    const result = await useCase.execute(RANGE);

    expect(result.getError().kind).toBe('INFRASTRUCTURE');
  });
});
