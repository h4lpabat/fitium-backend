/**
 * Códigos de error de aplicación del módulo de ventas. Se mantienen separados
 * de `error-codes.ts`.
 */
export const SaleErrorCode = {
  /** La caja indicada no existe o no está abierta (no se puede vender). */
  CASH_REGISTER_NOT_OPEN: 'SALE_CASH_REGISTER_NOT_OPEN',
  /** Uno de los productos de la venta no existe. */
  PRODUCT_NOT_FOUND: 'SALE_PRODUCT_NOT_FOUND',
  /** Uno de los productos de la venta está inactivo. */
  PRODUCT_INACTIVE: 'SALE_PRODUCT_INACTIVE',
  /** El total calculado por el servidor queda fuera del rango permitido. */
  TOTAL_OUT_OF_RANGE: 'SALE_TOTAL_OUT_OF_RANGE',
  /** En una venta a plazos el abono inicial debe ser menor que el total. */
  INITIAL_PAYMENT_NOT_LESS_THAN_TOTAL:
    'SALE_INITIAL_PAYMENT_NOT_LESS_THAN_TOTAL',
  /** El usuario autenticado no existe. */
  USER_NOT_FOUND: 'SALE_USER_NOT_FOUND',
  /** El cliente indicado no existe. */
  CUSTOMER_NOT_FOUND: 'SALE_CUSTOMER_NOT_FOUND',
  /** El cliente indicado está inactivo. */
  CUSTOMER_INACTIVE: 'SALE_CUSTOMER_INACTIVE',
  /** Una venta con plan de membresía exige cliente (también de contado). */
  CUSTOMER_REQUIRED_FOR_PLAN: 'SALE_CUSTOMER_REQUIRED_FOR_PLAN',
  /** El plan de membresía de la venta no existe. */
  PLAN_NOT_FOUND: 'SALE_PLAN_NOT_FOUND',
  /** El plan de membresía de la venta está inactivo. */
  PLAN_INACTIVE: 'SALE_PLAN_INACTIVE',
  /** Líneas inválidas (repetidas, más de un plan, producto y plan a la vez...). */
  INVALID_ITEMS: 'SALE_INVALID_ITEMS',
  /** La venta no existe. */
  NOT_FOUND: 'SALE_NOT_FOUND',
  /** Rango de fechas inválido en la consulta. */
  INVALID_DATE_RANGE: 'SALE_INVALID_DATE_RANGE',
  /** Fallo inesperado registrando la venta. */
  CREATE_FAILED: 'SALE_CREATE_FAILED',
  /** Fallo inesperado consultando ventas. */
  FIND_FAILED: 'SALE_FIND_FAILED',
  /**
   * Anulación: la caja de la venta (`sale.cashRegisterId`) ya no está abierta.
   * Solo se anula mientras su caja siga abierta.
   */
  CASH_REGISTER_CLOSED: 'SALE_CASH_REGISTER_CLOSED',
  /** Anulación: la venta ya estaba anulada. */
  ALREADY_CANCELLED: 'SALE_ALREADY_CANCELLED',
  /** Anulación: el motivo no cumple las reglas del dominio. */
  INVALID_CANCELLATION_REASON: 'SALE_INVALID_CANCELLATION_REASON',
  /**
   * Anulación: el cliente tiene una membresía ACTIVE de OTRA venta (no
   * anulada) encadenada después de la de esta venta. Anularla dejaría un hueco
   * sin cobertura; hay que anular primero la venta posterior.
   */
  HAS_LATER_MEMBERSHIP: 'SALE_HAS_LATER_MEMBERSHIP',
  /** Fallo inesperado anulando la venta. */
  CANCEL_FAILED: 'SALE_CANCEL_FAILED',
  /**
   * The `Idempotency-Key` already belongs to a sale of another user or to a
   * sale with a different payload (shared wire code with payments).
   */
  IDEMPOTENCY_KEY_REUSED: 'IDEMPOTENCY_KEY_REUSED',
} as const;

export type SaleErrorCode = (typeof SaleErrorCode)[keyof typeof SaleErrorCode];
