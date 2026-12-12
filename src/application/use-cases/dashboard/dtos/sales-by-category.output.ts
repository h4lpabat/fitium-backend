import { DashboardPeriodOutput } from './dashboard-period.output';

export interface CategorySaleOutput {
  categoryId: string;
  name: string;
  quantity: number;
  revenue: number;
}

/** Ventas de productos agrupadas por categoría en el periodo. */
export interface SalesByCategoryOutput {
  period: DashboardPeriodOutput;
  items: CategorySaleOutput[];
}
