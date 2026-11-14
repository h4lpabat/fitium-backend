import { z } from 'zod';

/** Tope de magnitud de una cantidad (coincide con MAX_STOCK del dominio). */
const MAX_MOVEMENT_QUANTITY = 1_000_000;

/** Entrada de inventario (IN): cantidad entera positiva. */
export const CreateInventoryMovementSchema = z.object({
  productId: z.uuid({ message: 'El ID del producto debe ser un UUID' }),
  saleId: z.uuid({ message: 'El ID de la venta debe ser un UUID' }).optional(),
  quantity: z
    .number()
    .int('La cantidad debe ser un número entero')
    .positive('La cantidad debe ser mayor que cero')
    .max(
      MAX_MOVEMENT_QUANTITY,
      `La cantidad no puede superar ${MAX_MOVEMENT_QUANTITY}`,
    ),
});

export type CreateInventoryMovementRequestDto = z.infer<
  typeof CreateInventoryMovementSchema
>;

/**
 * Ajuste de inventario (ADJUSTMENT): DELTA entero con signo, distinto de
 * cero. Positivo suma unidades, negativo las resta.
 */
export const CreateAdjustmentInventoryMovementSchema = z.object({
  productId: z.uuid({ message: 'El ID del producto debe ser un UUID' }),
  quantity: z
    .number()
    .int('La cantidad debe ser un número entero')
    .min(
      -MAX_MOVEMENT_QUANTITY,
      `La cantidad no puede ser menor que -${MAX_MOVEMENT_QUANTITY}`,
    )
    .max(
      MAX_MOVEMENT_QUANTITY,
      `La cantidad no puede superar ${MAX_MOVEMENT_QUANTITY}`,
    )
    .refine((value) => value !== 0, {
      message: 'La cantidad del ajuste no puede ser cero',
    }),
});

export type CreateAdjustmentInventoryMovementRequestDto = z.infer<
  typeof CreateAdjustmentInventoryMovementSchema
>;
