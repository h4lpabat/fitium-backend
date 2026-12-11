import { DashboardGranularity } from 'src/shared/dashboard-period';
import { DashboardPeriodOutput } from './dashboard-period.output';

export interface RevenueSeriesPointOutput {
  /** Inicio del bucket (`YYYY-MM-DD`, día de Bogotá). */
  date: string;
  /** Dinero cobrado en el bucket (pagos de ventas no anuladas). */
  payments: number;
  /** Dinero facturado en el bucket (ventas no anuladas). */
  salesTotal: number;
  salesCount: number;
}

/** Serie de ingresos cobrados vs. facturados para graficar en el tiempo. */
export interface RevenueSeriesOutput {
  period: DashboardPeriodOutput;
  granularity: DashboardGranularity;
  /** Sin huecos: los buckets sin datos llegan en 0. */
  points: RevenueSeriesPointOutput[];
  totals: {
    payments: number;
    salesTotal: number;
    salesCount: number;
  };
}
