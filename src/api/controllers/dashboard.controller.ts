import { Controller, Get, Query } from '@nestjs/common';
import { ZodValidationPipe } from 'nestjs-zod';
import { GetDashboardSummaryUseCase } from 'src/application/use-cases/dashboard/get-dashboard-summary.use-case';
import { GetMembershipsOverviewUseCase } from 'src/application/use-cases/dashboard/get-memberships-overview.use-case';
import { GetNewCustomersSeriesUseCase } from 'src/application/use-cases/dashboard/get-new-customers-series.use-case';
import { GetPaymentsByMethodUseCase } from 'src/application/use-cases/dashboard/get-payments-by-method.use-case';
import { GetRevenueSeriesUseCase } from 'src/application/use-cases/dashboard/get-revenue-series.use-case';
import { GetSalesByCategoryUseCase } from 'src/application/use-cases/dashboard/get-sales-by-category.use-case';
import { GetStockOverviewUseCase } from 'src/application/use-cases/dashboard/get-stock-overview.use-case';
import { GetTopProductsUseCase } from 'src/application/use-cases/dashboard/get-top-products.use-case';
import {
  DashboardMembershipsQueryDto,
  DashboardMembershipsSchema,
  DashboardRangeQueryDto,
  DashboardRangeSchema,
  DashboardSeriesQueryDto,
  DashboardSeriesSchema,
  DashboardStockQueryDto,
  DashboardStockSchema,
  DashboardTopProductsQueryDto,
  DashboardTopProductsSchema,
} from '../dtos/dashboard/dashboard.request';
import { unwrap } from '../shared/unwrap';

/**
 * Endpoints de solo lectura para el dashboard. Todos los montos son COP
 * enteros y las fechas de las series son días de calendario de Bogotá.
 *
 * Sin `startDate`/`endDate`, los endpoints con periodo usan los últimos 30
 * días (incluido hoy).
 */
@Controller('dashboard')
export class DashboardController {
  constructor(
    private readonly getDashboardSummaryUseCase: GetDashboardSummaryUseCase,
    private readonly getRevenueSeriesUseCase: GetRevenueSeriesUseCase,
    private readonly getPaymentsByMethodUseCase: GetPaymentsByMethodUseCase,
    private readonly getTopProductsUseCase: GetTopProductsUseCase,
    private readonly getSalesByCategoryUseCase: GetSalesByCategoryUseCase,
    private readonly getNewCustomersSeriesUseCase: GetNewCustomersSeriesUseCase,
    private readonly getStockOverviewUseCase: GetStockOverviewUseCase,
    private readonly getMembershipsOverviewUseCase: GetMembershipsOverviewUseCase,
  ) {}

  /** KPIs del periodo + comparación con el periodo anterior. */
  @Get('summary')
  async summary(
    @Query(new ZodValidationPipe(DashboardRangeSchema))
    query: DashboardRangeQueryDto,
  ) {
    return unwrap(await this.getDashboardSummaryUseCase.execute(query));
  }

  /** Serie de ingresos cobrados vs. facturados (day|week|month). */
  @Get('revenue')
  async revenue(
    @Query(new ZodValidationPipe(DashboardSeriesSchema))
    query: DashboardSeriesQueryDto,
  ) {
    return unwrap(await this.getRevenueSeriesUseCase.execute(query));
  }

  /** Distribución de pagos por método. */
  @Get('payments-by-method')
  async paymentsByMethod(
    @Query(new ZodValidationPipe(DashboardRangeSchema))
    query: DashboardRangeQueryDto,
  ) {
    return unwrap(await this.getPaymentsByMethodUseCase.execute(query));
  }

  /** Productos más vendidos por unidades. */
  @Get('top-products')
  async topProducts(
    @Query(new ZodValidationPipe(DashboardTopProductsSchema))
    query: DashboardTopProductsQueryDto,
  ) {
    return unwrap(await this.getTopProductsUseCase.execute(query));
  }

  /** Ventas de productos agrupadas por categoría. */
  @Get('sales-by-category')
  async salesByCategory(
    @Query(new ZodValidationPipe(DashboardRangeSchema))
    query: DashboardRangeQueryDto,
  ) {
    return unwrap(await this.getSalesByCategoryUseCase.execute(query));
  }

  /** Clientes nuevos por periodo (day|week|month). */
  @Get('new-customers')
  async newCustomers(
    @Query(new ZodValidationPipe(DashboardSeriesSchema))
    query: DashboardSeriesQueryDto,
  ) {
    return unwrap(await this.getNewCustomersSeriesUseCase.execute(query));
  }

  /** Foto actual del inventario: agotados, stock bajo y valor. */
  @Get('stock')
  async stock(
    @Query(new ZodValidationPipe(DashboardStockSchema))
    query: DashboardStockQueryDto,
  ) {
    return unwrap(await this.getStockOverviewUseCase.execute(query));
  }

  /** Membresías: activas, por vencer, nuevas y ingresos por plan. */
  @Get('memberships')
  async memberships(
    @Query(new ZodValidationPipe(DashboardMembershipsSchema))
    query: DashboardMembershipsQueryDto,
  ) {
    return unwrap(await this.getMembershipsOverviewUseCase.execute(query));
  }
}
