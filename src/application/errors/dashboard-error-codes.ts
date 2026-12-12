/**
 * Códigos de error de aplicación del módulo de dashboard. Se mantienen
 * separados de `error-codes.ts`, igual que los de caja.
 */
export const DashboardErrorCode = {
  /** `startDate` posterior a `endDate` (o al fin por defecto). */
  INVALID_RANGE: 'DASHBOARD_INVALID_RANGE',
  /** Range longer than allowed for its granularity (366 days / 5 years). */
  RANGE_TOO_LONG: 'DASHBOARD_RANGE_TOO_LONG',
  /** A date falls outside the years 2000..2100. */
  DATE_OUT_OF_BOUNDS: 'DASHBOARD_DATE_OUT_OF_BOUNDS',
} as const;

export type DashboardErrorCode =
  (typeof DashboardErrorCode)[keyof typeof DashboardErrorCode];
