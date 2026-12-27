import { Sale } from 'src/domain/entities/sale.entity';
import {
  SaleDetailDraft,
  SalePaymentDraft,
} from 'src/domain/repositories/sale.repository';
import { MembershipOutput } from '../use-cases/membership/dtos/membership.output';
import { CreateSaleOutput } from '../use-cases/sale/dtos/create-sale.output';
import { CustomerHistorySaleOutput } from '../use-cases/customer/dtos/get-customer-history.output';
import { SaleOutput } from '../use-cases/sale/dtos/sale.output';

export class SaleMapper {
  static toResponseDTO(
    sale: Sale,
    details: SaleDetailDraft[] = [],
    payments: SalePaymentDraft[] = [],
    memberships: MembershipOutput[] = [],
  ): CreateSaleOutput {
    if (!sale.isPersisted()) {
      throw new Error('La venta no esta registrada');
    }

    return {
      id: sale.id as string,
      saleNumber: sale.saleNumber as number,
      cashRegisterId: sale.cashRegisterId,
      customerId: sale.customerId,
      paymentType: sale.paymentType,
      status: sale.status,
      total: sale.total,
      pendingBalance: sale.pendingBalance,
      items: details.map((detail) => ({
        productId: detail.productId ?? null,
        planId: detail.planId ?? null,
        description: detail.description,
        quantity: detail.quantity,
        unitPrice: detail.unitPrice,
        subtotal: detail.subtotal,
      })),
      payments: payments.map((payment) => ({
        amount: payment.amount,
        method: payment.method,
      })),
      memberships,
      createdAt: sale.createdAt,
    };
  }

  /** Cabecera de la venta para listados y detalle. */
  static toSummaryDTO(sale: Sale): SaleOutput {
    if (!sale.isPersisted()) {
      throw new Error('La venta no esta registrada');
    }

    return {
      id: sale.id as string,
      saleNumber: sale.saleNumber as number,
      cashRegisterId: sale.cashRegisterId,
      userId: sale.userId,
      customerId: sale.customerId,
      paymentType: sale.paymentType,
      status: sale.status,
      total: sale.total,
      pendingBalance: sale.pendingBalance,
      createdAt: sale.createdAt,
      cancelledAt: sale.cancelledAt,
      cancelledById: sale.cancelledById,
      cancellationReason: sale.cancellationReason,
    };
  }

  static toHistoryDTO(sale: Sale): CustomerHistorySaleOutput {
    if (!sale.isPersisted()) {
      throw new Error('La venta no esta registrada');
    }

    return {
      id: sale.id as string,
      saleNumber: sale.saleNumber as number,
      createdAt: sale.createdAt as Date,
      paymentType: sale.paymentType,
      total: sale.total,
      pendingBalance: sale.pendingBalance,
      status: sale.status,
    };
  }
}
