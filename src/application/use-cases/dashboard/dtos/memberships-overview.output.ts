import { DashboardPeriodOutput } from './dashboard-period.output';

export interface PlanRevenueOutput {
  planId: string;
  name: string;
  /** Membresías vendidas del plan en el periodo. */
  count: number;
  revenue: number;
}

/** Resumen del negocio de membresías (núcleo de un gimnasio). */
export interface MembershipsOverviewOutput {
  period: DashboardPeriodOutput;
  /** Membresías ACTIVE ahora (no depende del periodo). */
  activeCount: number;
  /** ACTIVE que vencen en los próximos `expiringSoonDays` días. */
  expiringSoonCount: number;
  expiringSoonDays: number;
  /** Membresías creadas en el periodo. */
  newCount: number;
  /** Canceladas con `updatedAt` dentro del periodo (proxy de la cancelación). */
  cancelledCount: number;
  /** Ingresos por plan vendido en el periodo, de mayor a menor. */
  revenueByPlan: PlanRevenueOutput[];
}
