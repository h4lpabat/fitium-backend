import { DashboardPeriodOutput } from './dashboard-period.output';

/** KPIs del negocio para el periodo consultado (montos COP enteros). */
export interface DashboardSummaryOutput {
  period: DashboardPeriodOutput;
  /** Periodo inmediatamente anterior de igual duración (para comparativas). */
  previousPeriod: DashboardPeriodOutput;
  revenue: {
    /** Dinero cobrado: pagos de ventas no anuladas. */
    paymentsReceived: number;
    /** Dinero facturado: total de ventas no anuladas. */
    salesTotal: number;
    /** Saldo pendiente de ventas PENDING creadas en el periodo. */
    pendingBalance: number;
    previousPaymentsReceived: number;
    previousSalesTotal: number;
    /** `null` cuando el periodo anterior fue 0. */
    paymentsReceivedChangePct: number | null;
    salesTotalChangePct: number | null;
  };
  sales: {
    /** Ventas no anuladas (PAID + PENDING). */
    count: number;
    paidCount: number;
    pendingCount: number;
    cancelledCount: number;
    /** salesTotal / count, redondeado a pesos. */
    averageTicket: number;
    previousCount: number;
    /** `null` cuando el periodo anterior fue 0. */
    countChangePct: number | null;
  };
  customers: {
    newCount: number;
    previousNewCount: number;
    /** `null` cuando el periodo anterior fue 0. */
    newCountChangePct: number | null;
  };
  /** Σ saldo pendiente de TODAS las ventas PENDING (cuentas por cobrar). */
  accountsReceivable: number;
  memberships: {
    activeCount: number;
    /** Activas que vencen en los próximos 7 días (ventana fija del resumen). */
    expiringSoonCount: number;
  };
  stock: {
    totalProducts: number;
    activeProducts: number;
    outOfStockCount: number;
    /** Activos con 1..`lowStockThreshold` unidades. */
    lowStockCount: number;
    /** Σ stock × price de productos activos (precio de venta). */
    inventoryValue: number;
    lowStockThreshold: number;
  };
}
