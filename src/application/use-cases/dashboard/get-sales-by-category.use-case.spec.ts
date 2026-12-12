import { DashboardErrorCode } from 'src/application/errors/dashboard-error-codes';
import { RepositoryError } from 'src/domain/errors/repository.error';
import {
  DashboardCategorySale,
  DashboardRepository,
} from 'src/domain/repositories/dashboard.repository';
import { Result } from 'src/shared/result';
import { GetSalesByCategoryUseCase } from './get-sales-by-category.use-case';

const RANGE = {
  startDate: new Date('2026-11-01T05:00:00.000Z'),
  endDate: new Date('2026-12-01T04:59:59.999Z'),
};

function setup(items: Result<DashboardCategorySale[], RepositoryError>) {
  const repository = {
    getSalesByCategory: jest.fn().mockResolvedValue(items),
  };

  return {
    repository,
    useCase: new GetSalesByCategoryUseCase(
      repository as unknown as DashboardRepository,
    ),
  };
}

describe('GetSalesByCategoryUseCase', () => {
  it('returns the period and the category totals', async () => {
    const items = [
      { categoryId: 'c1', name: 'Bebidas', quantity: 3, revenue: 9_000 },
    ];
    const { useCase, repository } = setup(
      Result.ok<DashboardCategorySale[], RepositoryError>(items),
    );

    const result = await useCase.execute(RANGE);

    expect(repository.getSalesByCategory).toHaveBeenCalledWith({
      start: RANGE.startDate,
      end: RANGE.endDate,
    });
    expect(result.getValue()).toEqual({
      period: { startDate: '2026-11-01', endDate: '2026-11-30' },
      items,
    });
  });

  it('rejects an inverted range without querying', async () => {
    const { useCase, repository } = setup(
      Result.ok<DashboardCategorySale[], RepositoryError>([]),
    );

    const result = await useCase.execute({
      startDate: RANGE.endDate,
      endDate: RANGE.startDate,
    });

    expect(result.getError().code).toBe(DashboardErrorCode.INVALID_RANGE);
    expect(repository.getSalesByCategory).not.toHaveBeenCalled();
  });

  it('propagates a repository failure', async () => {
    const { useCase } = setup(
      Result.fail<DashboardCategorySale[], RepositoryError>(
        RepositoryError.timeout(),
      ),
    );

    const result = await useCase.execute(RANGE);

    expect(result.getError().kind).toBe('INFRASTRUCTURE');
  });
});
