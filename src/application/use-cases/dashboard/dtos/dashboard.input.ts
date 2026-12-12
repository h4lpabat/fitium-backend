import { DashboardGranularity } from 'src/shared/dashboard-period';
import { DashboardRangeInput } from '../dashboard-range';

/** Rango del dashboard, sin más parámetros. */
export type DashboardRangeQuery = DashboardRangeInput;

/** Serie temporal agrupada por día/semana/mes. */
export interface DashboardSeriesInput extends DashboardRangeInput {
  granularity: DashboardGranularity;
}

/** Ranking de productos más vendidos. */
export interface DashboardTopProductsInput extends DashboardRangeInput {
  limit: number;
}

/** Estado del inventario (no depende de un periodo). */
export interface DashboardStockInput {
  threshold: number;
  limit: number;
}

/** Resumen de membresías en un periodo. */
export interface DashboardMembershipsInput extends DashboardRangeInput {
  expiringDays: number;
}
