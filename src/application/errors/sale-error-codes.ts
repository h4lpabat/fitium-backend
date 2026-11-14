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
  /** Fallo inesperado registrando la venta. */
  CREATE_FAILED: 'SALE_CREATE_FAILED',
} as const;

export type SaleErrorCode = (typeof SaleErrorCode)[keyof typeof SaleErrorCode];
