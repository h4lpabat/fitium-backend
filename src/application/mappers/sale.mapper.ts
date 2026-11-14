import { Sale } from 'src/domain/entities/sale.entity';
import { CreateSaleOutput } from '../use-cases/sale/dtos/create-sale.output';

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
}
