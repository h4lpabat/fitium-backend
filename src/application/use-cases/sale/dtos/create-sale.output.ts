import { SaleStatusEnum } from 'src/domain/entities/sale.entity';

export interface CreateSaleOutput {
  id: string;
  cashRegisterId: string;
  customerId?: string;
  total: number;
  pendingBalance?: number;
  status?: SaleStatusEnum;
}
