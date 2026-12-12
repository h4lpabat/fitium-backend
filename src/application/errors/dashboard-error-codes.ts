/**
 * Códigos de error de aplicación del módulo de dashboard. Se mantienen
 * separados de `error-codes.ts`, igual que los de caja.
 */
export const DashboardErrorCode = {
  /** `startDate` posterior a `endDate` (o al fin por defecto). */
  INVALID_RANGE: 'DASHBOARD_INVALID_RANGE',
} as const;

export type DashboardErrorCode =
  (typeof DashboardErrorCode)[keyof typeof DashboardErrorCode];
