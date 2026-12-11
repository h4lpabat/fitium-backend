import { DashboardGranularity } from 'src/shared/dashboard-period';
import { DashboardPeriodOutput } from './dashboard-period.output';

export interface NewCustomersPointOutput {
  /** Inicio del bucket (`YYYY-MM-DD`, día de Bogotá). */
  date: string;
  count: number;
}

/** Clientes nuevos por periodo (crecimiento de la base de clientes). */
export interface NewCustomersOutput {
  period: DashboardPeriodOutput;
  granularity: DashboardGranularity;
  total: number;
  /** Sin huecos: los buckets sin datos llegan en 0. */
  points: NewCustomersPointOutput[];
}
