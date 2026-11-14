import {
  PaymentMethodEnum,
  PaymentTypeEnum,
  SaleStatusEnum,
} from 'src/domain/entities/sale.entity';

export interface CreateSaleItemOutput {
  productId: string;
  description: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
}

export interface CreateSalePaymentOutput {
  amount: number;
  method: PaymentMethodEnum;
}

export interface CreateSaleOutput {
  id: string;
  cashRegisterId: string;
  customerId: string | null;
  paymentType: PaymentTypeEnum;
  status: SaleStatusEnum;
  total: number;
  pendingBalance: number;
  items: CreateSaleItemOutput[];
  payments: CreateSalePaymentOutput[];
  createdAt: Date | null;
}
