import { Test } from '@nestjs/testing';
import { GetDashboardSummaryUseCase } from 'src/application/use-cases/dashboard/get-dashboard-summary.use-case';
import { GetMembershipsOverviewUseCase } from 'src/application/use-cases/dashboard/get-memberships-overview.use-case';
import { GetNewCustomersSeriesUseCase } from 'src/application/use-cases/dashboard/get-new-customers-series.use-case';
import { GetPaymentsByMethodUseCase } from 'src/application/use-cases/dashboard/get-payments-by-method.use-case';
import { GetRevenueSeriesUseCase } from 'src/application/use-cases/dashboard/get-revenue-series.use-case';
import { GetSalesByCategoryUseCase } from 'src/application/use-cases/dashboard/get-sales-by-category.use-case';
import { GetStockOverviewUseCase } from 'src/application/use-cases/dashboard/get-stock-overview.use-case';
import { GetTopProductsUseCase } from 'src/application/use-cases/dashboard/get-top-products.use-case';
import { PrismaDashboardRepository } from 'src/infrastructure/persistence/prisma/prisma-dashboard.repository';
import { PrismaModule } from 'src/prisma/prisma.module';
import { PrismaService } from 'src/prisma/prisma.service';
import { DashboardController } from '../controllers/dashboard.controller';
import { DashboardModule } from './dashboard.module';

/** DI smoke test (no database) of the dashboard module. */
describe('DashboardModule (DI)', () => {
  async function compileModule() {
    return Test.createTestingModule({
      imports: [PrismaModule, DashboardModule],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      .compile();
  }

  it('resolves the controller and every dashboard use case', async () => {
    const moduleRef = await compileModule();

    for (const useCase of [
      GetDashboardSummaryUseCase,
      GetRevenueSeriesUseCase,
      GetPaymentsByMethodUseCase,
      GetTopProductsUseCase,
      GetSalesByCategoryUseCase,
      GetNewCustomersSeriesUseCase,
      GetStockOverviewUseCase,
      GetMembershipsOverviewUseCase,
    ]) {
      expect(moduleRef.get(useCase)).toBeInstanceOf(useCase);
    }
    expect(moduleRef.get(DashboardController)).toBeInstanceOf(
      DashboardController,
    );
  });

  it('shares the global PrismaDashboardRepository', async () => {
    const moduleRef = await compileModule();
    const prismaModule = moduleRef.select(PrismaModule);

    expect(prismaModule.get(PrismaDashboardRepository, { strict: true })).toBe(
      moduleRef.get(PrismaDashboardRepository),
    );
  });
});
