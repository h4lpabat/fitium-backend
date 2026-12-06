/**
 * Códigos de error de aplicación del módulo de inventario (productos y
 * movimientos de inventario). Se mantienen separados de `error-codes.ts`.
 */
export const InventoryErrorCode = {
  /** La salida o el ajuste negativo dejaría el stock por debajo de cero. */
  INSUFFICIENT_STOCK: 'INVENTORY_INSUFFICIENT_STOCK',
  /** El ajuste no cambia el stock actual del producto. */
  STOCK_UNCHANGED: 'INVENTORY_STOCK_UNCHANGED',
  /** Fallo inesperado registrando un movimiento de inventario. */
  MOVEMENT_CREATE_FAILED: 'INVENTORY_MOVEMENT_CREATE_FAILED',
  /** Fallo inesperado creando un producto (y su movimiento inicial). */
  PRODUCT_CREATE_FAILED: 'PRODUCT_CREATE_FAILED',
} as const;

export type InventoryErrorCode =
  (typeof InventoryErrorCode)[keyof typeof InventoryErrorCode];
