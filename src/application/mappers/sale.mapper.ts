import { Sale } from 'src/domain/entities/sale.entity';
import {
  SaleDetailDraft,
  SalePaymentDraft,
} from 'src/domain/repositories/sale.repository';
import { CreateSaleOutput } from '../use-cases/sale/dtos/create-sale.output';

export class SaleMapper {
  static toResponseDTO(
    sale: Sale,
    details: SaleDetailDraft[] = [],
    payments: SalePaymentDraft[] = [],
  ): CreateSaleOutput {
    if (!sale.isPersisted()) {
      throw new Error('La venta no esta registrada');
    }

    return {
      id: sale.id as string,
      cashRegisterId: sale.cashRegisterId,
      customerId: sale.customerId,
      paymentType: sale.paymentType,
      status: sale.status,
      total: sale.total,
      pendingBalance: sale.pendingBalance,
      items: details.map((detail) => ({
        productId: detail.productId,
        description: detail.description,
        quantity: detail.quantity,
        unitPrice: detail.unitPrice,
        subtotal: detail.subtotal,
      })),
      payments: payments.map((payment) => ({
        amount: payment.amount,
        method: payment.method,
      })),
      createdAt: sale.createdAt,
    };
  }
}
