export interface SaleItemOutput {
  id: string;
  saleId: string;
  productId: string | null;
  planId: string | null;
  description: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
  createdAt: Date | null;
}
