import { SaleItem } from 'src/domain/entities/sale-item.entity';
import { SaleItemOutput } from '../use-cases/sale-item/dtos/sale-item.output';

export class SaleItemMapper {
  static toResponseDTO(item: SaleItem): SaleItemOutput {
    if (!item.isPersisted()) {
      throw new Error('La línea de venta no esta registrada');
    }

    return {
      id: item.id as string,
      saleId: item.saleId,
      productId: item.productId,
      planId: item.planId,
      description: item.description,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      subtotal: item.subtotal,
      createdAt: item.createdAt,
    };
  }
}
