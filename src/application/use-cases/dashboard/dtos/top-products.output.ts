import { DashboardPeriodOutput } from './dashboard-period.output';

export interface TopProductOutput {
  productId: string;
  name: string;
  quantity: number;
  revenue: number;
}

/** Productos más vendidos por unidades en el periodo. */
export interface TopProductsOutput {
  period: DashboardPeriodOutput;
  limit: number;
  items: TopProductOutput[];
}
