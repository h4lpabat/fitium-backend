import {
  PaymentTypeEnum,
  SaleStatusEnum,
} from 'src/domain/entities/sale.entity';
import { MembershipOutput } from '../../membership/dtos/membership.output';
import { PaymentOutput } from '../../payment/dtos/payment.output';
import { SaleItemOutput } from '../../sale-item/dtos/sale-item.output';

/** Cabecera de una venta (listados). */
export interface SaleOutput {
  id: string;
  /** Consecutive number of the sale (1, 2, 3...). */
  saleNumber: number;
  cashRegisterId: string;
  userId: string;
  customerId: string | null;
  paymentType: PaymentTypeEnum;
  status: SaleStatusEnum;
  total: number;
  pendingBalance: number;
  createdAt: Date | null;
  cancelledAt: Date | null;
  cancelledById: string | null;
  cancellationReason: string | null;
}

/** Venta completa: cabecera + líneas + pagos + membresías creadas. */
export interface SaleDetailOutput extends SaleOutput {
  /** Consecutive number of the register the sale was made in. */
  cashRegisterNumber: number;
  /** Name of who made the sale. */
  userName: string;
  /** Name of who cancelled it; `null` if it is not cancelled. */
  cancelledByName: string | null;
  items: SaleItemOutput[];
  payments: PaymentOutput[];
  memberships: MembershipOutput[];
}
