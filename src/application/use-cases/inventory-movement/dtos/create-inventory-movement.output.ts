export interface CreateInventoryMovementOutput {
  id: string;
  productId: string;
  userId: string;
  saleId?: string;
  type: string;
  quantity: number;
}
