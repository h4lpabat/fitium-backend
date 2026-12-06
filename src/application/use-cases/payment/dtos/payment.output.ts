import { PaymentMethodEnum } from 'src/domain/entities/sale.entity';

export interface PaymentOutput {
  id: string;
  saleId: string;
  cashRegisterId: string;
  userId: string;
  amount: number;
  method: PaymentMethodEnum;
  createdAt: Date | null;
}
