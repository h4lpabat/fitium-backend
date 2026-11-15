import {
  PaymentTypeEnum,
  SaleStatusEnum,
} from 'src/domain/entities/sale.entity';

export interface FindAllSalesInput {
  cashRegisterId?: string;
  customerId?: string;
  status?: SaleStatusEnum;
  paymentType?: PaymentTypeEnum;
  startDate?: Date;
  endDate?: Date;
}
