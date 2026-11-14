export interface CreateSaleInput {
  cashRegisterId: string;
  customerId?: string;
  total: number;
  pendingBalance?: number;
}
