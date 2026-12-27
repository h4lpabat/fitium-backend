import {
  PaymentTypeEnum,
  SaleStatusEnum,
} from 'src/domain/entities/sale.entity';
import { MembershipStatusEnum } from 'src/domain/enums/membership-status.enum';

export interface CustomerHistoryCustomerOutput {
  id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  status: boolean;
}

export interface CustomerHistoryMembershipOutput {
  id: string;
  planName: string | null;
  startDate: Date;
  endDate: Date;
  status: MembershipStatusEnum;
}

export interface CustomerHistorySaleOutput {
  id: string;
  saleNumber: number;
  createdAt: Date;
  paymentType: PaymentTypeEnum;
  total: number;
  pendingBalance: number;
  status: SaleStatusEnum;
}

export interface GetCustomerHistoryOutput {
  customer: CustomerHistoryCustomerOutput;
  pendingBalance: number;
  currentMembership: CustomerHistoryMembershipOutput | null;
  sales: CustomerHistorySaleOutput[];
}
