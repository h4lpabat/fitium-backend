import { SaleStatusEnum } from 'src/domain/entities/sale.entity';
import { PaymentOutput } from './payment.output';

/** Resultado de un abono: el pago creado y el estado resultante de la venta. */
export interface RegisterInstallmentPaymentOutput {
  payment: PaymentOutput;
  sale: {
    id: string;
    total: number;
    pendingBalance: number;
    status: SaleStatusEnum;
  };
}
