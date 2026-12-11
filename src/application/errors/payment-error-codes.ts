/**
 * Códigos de error de aplicación del módulo de pagos. Se mantienen separados
 * de `error-codes.ts`.
 */
export const PaymentErrorCode = {
  /** No hay una caja abierta (o se cerró mientras se registraba el abono). */
  CASH_REGISTER_NOT_OPEN: 'PAYMENT_CASH_REGISTER_NOT_OPEN',
  /** La venta a la que se quiere abonar no existe. */
  SALE_NOT_FOUND: 'PAYMENT_SALE_NOT_FOUND',
  /** Solo se pueden registrar abonos en ventas a plazos. */
  SALE_NOT_INSTALLMENTS: 'PAYMENT_SALE_NOT_INSTALLMENTS',
  /** La venta está cancelada. */
  SALE_CANCELLED: 'PAYMENT_SALE_CANCELLED',
  /** La venta ya no tiene saldo pendiente. */
  SALE_ALREADY_PAID: 'PAYMENT_SALE_ALREADY_PAID',
  /** El abono supera el saldo pendiente de la venta. */
  AMOUNT_EXCEEDS_BALANCE: 'PAYMENT_AMOUNT_EXCEEDS_BALANCE',
  /** El usuario autenticado no existe. */
  USER_NOT_FOUND: 'PAYMENT_USER_NOT_FOUND',
  /** El pago no existe. */
  NOT_FOUND: 'PAYMENT_NOT_FOUND',
  /** Rango de fechas inválido en la consulta. */
  INVALID_DATE_RANGE: 'PAYMENT_INVALID_DATE_RANGE',
  /** Fallo inesperado registrando el abono. */
  CREATE_FAILED: 'PAYMENT_CREATE_FAILED',
  /** Fallo inesperado consultando pagos. */
  FIND_FAILED: 'PAYMENT_FIND_FAILED',
  /**
   * The `Idempotency-Key` already belongs to a payment of another user or to
   * a payment with a different payload (shared wire code with sales).
   */
  IDEMPOTENCY_KEY_REUSED: 'IDEMPOTENCY_KEY_REUSED',
} as const;

export type PaymentErrorCode =
  (typeof PaymentErrorCode)[keyof typeof PaymentErrorCode];
