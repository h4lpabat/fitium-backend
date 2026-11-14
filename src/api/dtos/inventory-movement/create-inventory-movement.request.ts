import { z } from 'zod';

export const CreateInventoryMovementSchema = z.object({
  productId: z.uuid({ message: 'El ID del producto debe ser un UUID' }),
  saleId: z.uuid({ message: 'El ID de la venta debe ser un UUID' }).optional(),
  quantity: z.number().positive('La cantidad debe ser mayor que cero'),
});

export type CreateInventoryMovementRequestDto = z.infer<
  typeof CreateInventoryMovementSchema
>;
