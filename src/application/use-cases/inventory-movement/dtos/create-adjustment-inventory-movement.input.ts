export interface CreateAdjustmentInventoryMovementInput {
  productId: string;
  /** Stock final deseado (conteo físico). Puede ser cero. */
  targetStock: number;
}
