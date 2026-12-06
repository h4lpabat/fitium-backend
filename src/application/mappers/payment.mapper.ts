import { Payment } from 'src/domain/entities/payment.entity';
import { Sale } from 'src/domain/entities/sale.entity';
import { PaymentOutput } from '../use-cases/payment/dtos/payment.output';
import { RegisterInstallmentPaymentOutput } from '../use-cases/payment/dtos/register-installment-payment.output';

export class PaymentMapper {
  static toResponseDTO(payment: Payment): PaymentOutput {
    if (!payment.isPersisted()) {
      throw new Error('El pago no esta registrado');
    }

    return {
      id: payment.id as string,
      saleId: payment.saleId,
      cashRegisterId: payment.cashRegisterId,
      userId: payment.userId,
      amount: payment.amount,
      method: payment.method,
      createdAt: payment.createdAt,
    };
  }

  static toInstallmentResponseDTO(
    payment: Payment,
    sale: Sale,
  ): RegisterInstallmentPaymentOutput {
    if (!sale.isPersisted()) {
      throw new Error('La venta no esta registrada');
    }

    return {
      payment: PaymentMapper.toResponseDTO(payment),
      sale: {
        id: sale.id as string,
        total: sale.total,
        pendingBalance: sale.pendingBalance,
        status: sale.status,
      },
    };
  }
}
