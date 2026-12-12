import { DashboardPaymentMethod } from 'src/domain/repositories/dashboard.repository';
import { DashboardPeriodOutput } from './dashboard-period.output';

export interface PaymentMethodTotalOutput {
  method: DashboardPaymentMethod;
  amount: number;
  count: number;
  /** Porcentaje del total, redondeado a 2 decimales (0 si no hubo pagos). */
  percentage: number;
}

/** Distribución de los pagos recibidos por método (gráfica de torta). */
export interface PaymentsByMethodOutput {
  period: DashboardPeriodOutput;
  total: number;
  count: number;
  /** Siempre CASH, CARD y TRANSFER, en ese orden. */
  methods: PaymentMethodTotalOutput[];
}
