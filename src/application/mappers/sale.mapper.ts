import { Sale } from 'src/domain/entities/sale.entity';
import { CreateSaleOutput } from '../use-cases/sale/dtos/create-sale.output';
import { CustomerHistorySaleOutput } from '../use-cases/customer/dtos/get-customer-history.output';

export class SaleMapper {
  static toResponseDTO(sale: Sale): CreateSaleOutput {
    if (!sale.isPersisted()) {
      throw new Error('La venta no esta registrada');
    }

    return {
      id: sale.id as string,
      cashRegisterId: sale.cashRegisterId,
      total: sale.total,
      customerId: sale.customerId,
      pendingBalance: sale.pendingBalance,
      status: sale.status,
    };
  }

  static toHistoryDTO(sale: Sale): CustomerHistorySaleOutput {
    if (!sale.isPersisted()) {
      throw new Error('La venta no esta registrada');
    }

    return {
      id: sale.id as string,
      createdAt: sale.createdAt as Date,
      paymentType: sale.paymentType,
      total: sale.total,
      pendingBalance: sale.pendingBalance,
      status: sale.status,
    };
  }
}
