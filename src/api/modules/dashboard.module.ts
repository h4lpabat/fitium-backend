import { Module } from '@nestjs/common';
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
import { DashboardController } from '../controllers/dashboard.controller';

/**
 * Dashboard de solo lectura. Todos los casos de uso comparten el repositorio
 * de agregados (global, proporcionado por PrismaModule).
 */
@Module({
  imports: [PrismaModule],
  providers: [
    {
      provide: GetDashboardSummaryUseCase,
      useFactory: (repository: PrismaDashboardRepository) =>
        new GetDashboardSummaryUseCase(repository),
      inject: [PrismaDashboardRepository],
    },
    {
      provide: GetRevenueSeriesUseCase,
      useFactory: (repository: PrismaDashboardRepository) =>
        new GetRevenueSeriesUseCase(repository),
      inject: [PrismaDashboardRepository],
    },
    {
      provide: GetPaymentsByMethodUseCase,
      useFactory: (repository: PrismaDashboardRepository) =>
        new GetPaymentsByMethodUseCase(repository),
      inject: [PrismaDashboardRepository],
    },
    {
      provide: GetTopProductsUseCase,
      useFactory: (repository: PrismaDashboardRepository) =>
        new GetTopProductsUseCase(repository),
      inject: [PrismaDashboardRepository],
    },
    {
      provide: GetSalesByCategoryUseCase,
      useFactory: (repository: PrismaDashboardRepository) =>
        new GetSalesByCategoryUseCase(repository),
      inject: [PrismaDashboardRepository],
    },
    {
      provide: GetNewCustomersSeriesUseCase,
      useFactory: (repository: PrismaDashboardRepository) =>
        new GetNewCustomersSeriesUseCase(repository),
      inject: [PrismaDashboardRepository],
    },
    {
      provide: GetStockOverviewUseCase,
      useFactory: (repository: PrismaDashboardRepository) =>
        new GetStockOverviewUseCase(repository),
      inject: [PrismaDashboardRepository],
    },
    {
      provide: GetMembershipsOverviewUseCase,
      useFactory: (repository: PrismaDashboardRepository) =>
        new GetMembershipsOverviewUseCase(repository),
      inject: [PrismaDashboardRepository],
    },
  ],
  controllers: [DashboardController],
  exports: [],
})
export class DashboardModule {}
