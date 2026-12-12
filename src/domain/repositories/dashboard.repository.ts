import {
  DashboardGranularity,
  DashboardRange,
} from 'src/shared/dashboard-period';
import { Result } from 'src/shared/result';
import { RepositoryError } from '../errors/repository.error';

/**
 * Repositorio de LECTURA del dashboard.
 *
 * No devuelve entidades: devuelve agregados ya calculados en la base de datos
 * (GROUP BY / SUM / COUNT). Traer las filas para sumarlas en memoria sería
 * inviable con el volumen de ventas y pagos.
 */
export interface DashboardPeriodTotals {
  /** Σ pagos de ventas no anuladas (dinero realmente cobrado). */
  paymentsReceived: number;
  /** Σ total de ventas no anuladas (dinero facturado). */
  salesTotal: number;
  /** Ventas no anuladas (PAID + PENDING) creadas en el periodo. */
  salesCount: number;
  paidSalesCount: number;
  pendingSalesCount: number;
  cancelledSalesCount: number;
  /** Σ saldo pendiente de las ventas PENDING creadas en el periodo. */
  pendingBalance: number;
  /** Clientes creados en el periodo. */
  newCustomers: number;
}

/** Situación actual del negocio, independiente del periodo consultado. */
export interface DashboardBusinessSnapshot {
  /** Σ pendingBalance de todas las ventas PENDING (cuentas por cobrar). */
  accountsReceivable: number;
  /**
   * Distinct customers with a valid membership today: start <= today < end,
   * neither the membership nor its sale CANCELLED (same rule as
   * `GET /memberships?activeOn`).
   */
  activeMemberships: number;
  /**
   * Distinct active customers whose membership ends within the window
   * (today < end <= today + N) and who have no other valid membership
   * covering the day it ends (renewed customers are excluded).
   */
  expiringSoonMemberships: number;
  totalProducts: number;
  activeProducts: number;
  outOfStockProducts: number;
  lowStockProducts: number;
  /** Σ stock × price de los productos activos (valor a precio de venta). */
  inventoryValue: number;
}

export interface DashboardSnapshotOptions {
  /** Stock > 0 y <= threshold se considera "bajo". */
  lowStockThreshold: number;
  /** Ventana en días para membresías próximas a vencer. */
  expiringSoonDays: number;
}

export interface DashboardRevenueBucket {
  /** Inicio del bucket en `YYYY-MM-DD` (día de Bogotá). */
  bucket: string;
  /** Dinero cobrado (pagos de ventas no anuladas). */
  payments: number;
  /** Dinero facturado (ventas no anuladas). */
  salesTotal: number;
  salesCount: number;
}

export type DashboardPaymentMethod = 'CASH' | 'CARD' | 'TRANSFER';

export interface DashboardPaymentMethodTotal {
  method: DashboardPaymentMethod;
  amount: number;
  count: number;
}

export interface DashboardPaymentMethodBreakdown {
  total: number;
  count: number;
  /** Siempre CASH, CARD y TRANSFER (con ceros si no hubo pagos). */
  byMethod: DashboardPaymentMethodTotal[];
}

export interface DashboardTopProduct {
  productId: string;
  /**
   * CURRENT product name, not the `sale_details.description` snapshot taken
   * at sale time: a renamed product shows its new name for old sales too.
   */
  name: string;
  quantity: number;
  revenue: number;
}

export interface DashboardCategorySale {
  categoryId: string;
  /**
   * CURRENT category name. Lines are grouped by the product's CURRENT
   * category, so moving a product re-assigns its past sales too.
   */
  name: string;
  quantity: number;
  revenue: number;
}

export interface DashboardCustomerBucket {
  /** Inicio del bucket en `YYYY-MM-DD` (día de Bogotá). */
  bucket: string;
  count: number;
}

export interface DashboardLowStockProduct {
  id: string;
  name: string;
  stock: number;
  price: number;
  categoryName: string;
}

export interface DashboardStockOverview {
  totalProducts: number;
  activeProducts: number;
  outOfStockProducts: number;
  lowStockProducts: number;
  inventoryValue: number;
  lowStock: DashboardLowStockProduct[];
}

export interface DashboardPlanRevenue {
  planId: string;
  name: string;
  count: number;
  revenue: number;
}

export interface DashboardMembershipOverview {
  /** Same definition as `DashboardBusinessSnapshot.activeMemberships`. */
  activeCount: number;
  /** Same definition as `DashboardBusinessSnapshot.expiringSoonMemberships`. */
  expiringSoonCount: number;
  /**
   * Memberships CREATED in the period (by `createdAt`), including those
   * cancelled later. Not on the same basis as `revenueByPlan`, which excludes
   * cancelled sales: "10 new, 2 cancelled, revenue for 8" is expected.
   */
  newCount: number;
  /**
   * Memberships whose status is CANCELLED and whose last update falls in the
   * period. `updatedAt` is a proxy for the cancellation date (there is no
   * `cancelledAt` on memberships); a later edit would move it.
   */
  cancelledCount: number;
  /** Plan lines of NON-cancelled sales created in the period. */
  revenueByPlan: DashboardPlanRevenue[];
}

/** Everything the summary reads, taken from one consistent snapshot. */
export interface DashboardSummaryData {
  current: DashboardPeriodTotals;
  previous: DashboardPeriodTotals;
  snapshot: DashboardBusinessSnapshot;
}

export interface DashboardRepository {
  /**
   * Period totals for `range` and `previousRange` plus the business snapshot,
   * all read in one consistent (REPEATABLE READ, read-only) transaction.
   */
  getSummaryData(
    range: DashboardRange,
    previousRange: DashboardRange,
    options: DashboardSnapshotOptions,
  ): Promise<Result<DashboardSummaryData, RepositoryError>>;

  getRevenueSeries(
    range: DashboardRange,
    granularity: DashboardGranularity,
  ): Promise<Result<DashboardRevenueBucket[], RepositoryError>>;

  getPaymentsByMethod(
    range: DashboardRange,
  ): Promise<Result<DashboardPaymentMethodBreakdown, RepositoryError>>;

  getTopProducts(
    range: DashboardRange,
    limit: number,
  ): Promise<Result<DashboardTopProduct[], RepositoryError>>;

  getSalesByCategory(
    range: DashboardRange,
  ): Promise<Result<DashboardCategorySale[], RepositoryError>>;

  getNewCustomersSeries(
    range: DashboardRange,
    granularity: DashboardGranularity,
  ): Promise<Result<DashboardCustomerBucket[], RepositoryError>>;

  getStockOverview(
    threshold: number,
    limit: number,
  ): Promise<Result<DashboardStockOverview, RepositoryError>>;

  getMembershipOverview(
    range: DashboardRange,
    expiringDays: number,
  ): Promise<Result<DashboardMembershipOverview, RepositoryError>>;
}
