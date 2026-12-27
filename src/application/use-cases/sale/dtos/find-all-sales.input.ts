import {
  PaymentTypeEnum,
  SaleStatusEnum,
} from 'src/domain/entities/sale.entity';
import { PageInput } from 'src/application/shared/page';

export interface FindAllSalesInput extends PageInput {
  cashRegisterId?: string;
  customerId?: string;
  status?: SaleStatusEnum;
  paymentType?: PaymentTypeEnum;
  saleNumber?: number;
  startDate?: Date;
  endDate?: Date;
}
