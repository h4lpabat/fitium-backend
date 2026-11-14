export interface CreateAdjustmentInventoryMovementInput {
  productId: string;
  /** Delta con signo, distinto de cero: positivo suma, negativo resta. */
  quantity: number;
}
