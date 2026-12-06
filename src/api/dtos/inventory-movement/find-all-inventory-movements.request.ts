import { InventoryMovementTypeEnum } from 'src/domain/entities/inventory-movement.entity';
import { z } from 'zod';
import {
  bogotaDateFilter,
  DATE_RANGE_ORDER_ISSUE,
  isDateRangeOrdered,
} from '../shared/bogota-date-filter';

export const FindAllInventoryMovementsSchema = z
  .strictObject({
    productId: z
      .uuid({ message: 'El ID del producto debe ser un UUID' })
      .optional(),
    type: z
      .enum(InventoryMovementTypeEnum, {
        message:
          'El tipo de movimiento debe ser "IN", "SALE", "ADJUSTMENT" o "CANCELLATION"',
      })
      .optional(),
    startDate: bogotaDateFilter('start', 'La fecha inicial no es válida'),
    endDate: bogotaDateFilter('end', 'La fecha final no es válida'),
  })
  .refine(isDateRangeOrdered, DATE_RANGE_ORDER_ISSUE);

export type FindAllInventoryMovementsQueryDto = z.infer<
  typeof FindAllInventoryMovementsSchema
>;
