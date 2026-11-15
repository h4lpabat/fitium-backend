import { PaymentMethodEnum } from 'src/domain/entities/sale.entity';

/** Abono a una venta a plazos. El usuario sale del token, no del cuerpo. */
export interface RegisterInstallmentPaymentInput {
  saleId: string;
  amount: number;
  method: PaymentMethodEnum;
}
