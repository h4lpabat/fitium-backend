export interface LowStockProductOutput {
  id: string;
  name: string;
  stock: number;
  price: number;
  categoryName: string;
}

/**
 * Estado del inventario. No depende de un periodo: es la foto actual.
 * Los conteos solo consideran productos ACTIVOS (los inactivos no se venden
 * ni se reponen).
 */
export interface StockOverviewOutput {
  /** Productos activos con stock <= threshold (incluye los agotados). */
  threshold: number;
  totalProducts: number;
  activeProducts: number;
  outOfStockCount: number;
  /** Activos con 1..threshold unidades. */
  lowStockCount: number;
  /** Σ stock × price de productos activos (valor a precio de venta). */
  inventoryValue: number;
  lowStock: LowStockProductOutput[];
}
