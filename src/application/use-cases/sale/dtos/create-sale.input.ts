import { PaymentMethodEnum } from 'src/domain/entities/sale.entity';

export interface CreateSaleItemInput {
  productId: string;
  quantity: number;
}

type PaymentMethodInput = PaymentMethodEnum | `${PaymentMethodEnum}`;

interface CreateSaleBaseInput {
  cashRegisterId: string;
  items: CreateSaleItemInput[];
}

/** Venta de contado: un único pago por el total calculado en el servidor. */
export interface CreateCashSaleInput extends CreateSaleBaseInput {
  customerId?: string;
  paymentMethod: PaymentMethodInput;
}

/** Venta a plazos: cliente obligatorio y abono inicial opcional (< total). */
export interface CreateInstallmentsSaleInput extends CreateSaleBaseInput {
  customerId: string;
  initialPayment?: {
    amount: number;
    method: PaymentMethodInput;
  };
}
