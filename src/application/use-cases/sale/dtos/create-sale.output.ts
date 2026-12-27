import {
  PaymentMethodEnum,
  PaymentTypeEnum,
  SaleStatusEnum,
} from 'src/domain/entities/sale.entity';
import { MembershipOutput } from '../../membership/dtos/membership.output';

export interface CreateSaleItemOutput {
  /** Producto XOR plan: el otro va en `null`. */
  productId: string | null;
  planId: string | null;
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
  /** Consecutive number of the sale (1, 2, 3...). */
  saleNumber: number;
  cashRegisterId: string;
  customerId: string | null;
  paymentType: PaymentTypeEnum;
  status: SaleStatusEnum;
  total: number;
  pendingBalance: number;
  items: CreateSaleItemOutput[];
  payments: CreateSalePaymentOutput[];
  /** Membresías creadas por las líneas de plan (vacío si no hay plan). */
  memberships: MembershipOutput[];
  createdAt: Date | null;
}
