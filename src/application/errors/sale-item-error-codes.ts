/**
 * Códigos de error de aplicación del detalle de ventas. Se mantienen
 * separados de `error-codes.ts`.
 */
export const SaleItemErrorCode = {
  /** La línea de venta no existe. */
  NOT_FOUND: 'SALE_ITEM_NOT_FOUND',
  /** La venta cuyas líneas se consultan no existe. */
  SALE_NOT_FOUND: 'SALE_ITEM_SALE_NOT_FOUND',
  /** Fallo inesperado consultando líneas de venta. */
  FIND_FAILED: 'SALE_ITEM_FIND_FAILED',
} as const;

export type SaleItemErrorCode =
  (typeof SaleItemErrorCode)[keyof typeof SaleItemErrorCode];
