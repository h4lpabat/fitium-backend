/**
 * Códigos de error de aplicación del módulo de caja. Se mantienen separados
 * de `error-codes.ts`.
 */
export const CashRegisterErrorCode = {
  /** La caja no existe. */
  NOT_FOUND: 'CASH_REGISTER_NOT_FOUND',
  /** La caja ya estaba cerrada (cierre doble o concurrente). */
  ALREADY_CLOSED: 'CASH_REGISTER_ALREADY_CLOSED',
  /** Fallo inesperado cerrando la caja. */
  CLOSE_FAILED: 'CASH_REGISTER_CLOSE_FAILED',
} as const;

export type CashRegisterErrorCode =
  (typeof CashRegisterErrorCode)[keyof typeof CashRegisterErrorCode];
