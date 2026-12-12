import { RepositoryError } from 'src/domain/errors/repository.error';
import {
  DashboardRepository,
  DashboardStockOverview,
} from 'src/domain/repositories/dashboard.repository';
import { Result } from 'src/shared/result';
import { GetStockOverviewUseCase } from './get-stock-overview.use-case';

function setup(overview: Result<DashboardStockOverview, RepositoryError>) {
  const repository = {
    getStockOverview: jest.fn().mockResolvedValue(overview),
  };

  return {
    repository,
    useCase: new GetStockOverviewUseCase(
      repository as unknown as DashboardRepository,
    ),
  };
}

describe('GetStockOverviewUseCase', () => {
  it('maps the repository figures to the output names and echoes the threshold', async () => {
    const lowStock = [
      {
        id: 'p1',
        name: 'Agua',
        stock: 0,
        price: 3_000,
        categoryName: 'Bebidas',
      },
    ];
    const { useCase, repository } = setup(
      Result.ok<DashboardStockOverview, RepositoryError>({
        totalProducts: 120,
        activeProducts: 100,
        outOfStockProducts: 4,
        lowStockProducts: 9,
        inventoryValue: 5_500_000,
        lowStock,
      }),
    );

    const result = await useCase.execute({ threshold: 5, limit: 20 });

    expect(repository.getStockOverview).toHaveBeenCalledWith(5, 20);
    expect(result.getValue()).toEqual({
      threshold: 5,
      totalProducts: 120,
      activeProducts: 100,
      outOfStockCount: 4,
      lowStockCount: 9,
      inventoryValue: 5_500_000,
      lowStock,
    });
  });

  it('propagates a repository failure', async () => {
    const { useCase } = setup(
      Result.fail<DashboardStockOverview, RepositoryError>(
        RepositoryError.timeout(),
      ),
    );

    const result = await useCase.execute({ threshold: 5, limit: 20 });

    expect(result.getError().kind).toBe('INFRASTRUCTURE');
  });
});
