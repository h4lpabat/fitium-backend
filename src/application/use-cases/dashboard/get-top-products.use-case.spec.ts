import { DashboardErrorCode } from 'src/application/errors/dashboard-error-codes';
import { RepositoryError } from 'src/domain/errors/repository.error';
import {
  DashboardRepository,
  DashboardTopProduct,
} from 'src/domain/repositories/dashboard.repository';
import { Result } from 'src/shared/result';
import { GetTopProductsUseCase } from './get-top-products.use-case';

const RANGE = {
  startDate: new Date('2026-11-01T05:00:00.000Z'),
  endDate: new Date('2026-12-01T04:59:59.999Z'),
};

function setup(items: Result<DashboardTopProduct[], RepositoryError>) {
  const repository = { getTopProducts: jest.fn().mockResolvedValue(items) };

  return {
    repository,
    useCase: new GetTopProductsUseCase(
      repository as unknown as DashboardRepository,
    ),
  };
}

describe('GetTopProductsUseCase', () => {
  it('passes range and limit and returns the ranking as is', async () => {
    const items = [
      { productId: 'p1', name: 'Agua', quantity: 12, revenue: 36_000 },
    ];
    const { useCase, repository } = setup(
      Result.ok<DashboardTopProduct[], RepositoryError>(items),
    );

    const result = await useCase.execute({ ...RANGE, limit: 5 });

    expect(repository.getTopProducts).toHaveBeenCalledWith(
      { start: RANGE.startDate, end: RANGE.endDate },
      5,
    );
    expect(result.getValue()).toEqual({
      period: { startDate: '2026-11-01', endDate: '2026-11-30' },
      limit: 5,
      items,
    });
  });

  it('rejects a range longer than 5 years without querying', async () => {
    const { useCase, repository } = setup(
      Result.ok<DashboardTopProduct[], RepositoryError>([]),
    );

    const result = await useCase.execute({
      startDate: new Date('2010-01-01T05:00:00.000Z'),
      endDate: RANGE.endDate,
      limit: 5,
    });

    expect(result.getError().code).toBe(DashboardErrorCode.RANGE_TOO_LONG);
    expect(repository.getTopProducts).not.toHaveBeenCalled();
  });

  it('propagates a repository failure', async () => {
    const { useCase } = setup(
      Result.fail<DashboardTopProduct[], RepositoryError>(
        RepositoryError.timeout(),
      ),
    );

    const result = await useCase.execute({ ...RANGE, limit: 5 });

    expect(result.getError().kind).toBe('INFRASTRUCTURE');
  });
});
