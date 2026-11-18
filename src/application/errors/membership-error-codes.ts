/**
 * Códigos de error de aplicación del módulo de membresías. Se mantienen
 * separados de `error-codes.ts`.
 */
export const MembershipErrorCode = {
  /** La membresía no existe. */
  NOT_FOUND: 'MEMBERSHIP_NOT_FOUND',
  /** El cliente cuyas membresías se consultan no existe. */
  CUSTOMER_NOT_FOUND: 'MEMBERSHIP_CUSTOMER_NOT_FOUND',
  /** Fallo inesperado consultando membresías. */
  FIND_FAILED: 'MEMBERSHIP_FIND_FAILED',
  /** Fallo inesperado expirando membresías vencidas (proceso programado). */
  EXPIRE_FAILED: 'MEMBERSHIP_EXPIRE_FAILED',
} as const;

export type MembershipErrorCode =
  (typeof MembershipErrorCode)[keyof typeof MembershipErrorCode];
