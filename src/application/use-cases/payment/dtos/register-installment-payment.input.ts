import { PaymentMethodEnum } from 'src/domain/entities/sale.entity';

/** Abono a una venta a plazos. El usuario sale del token, no del cuerpo. */
export interface RegisterInstallmentPaymentInput {
  saleId: string;
  amount: number;
  method: PaymentMethodEnum;
  /**
   * `Idempotency-Key` header (UUID, lower case). Retrying with the same key
   * returns the payment already registered instead of creating a new one.
   */
  idempotencyKey?: string;
}
