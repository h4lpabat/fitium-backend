import { z } from 'zod';

/** Tope de magnitud de una cantidad (coincide con MAX_STOCK del dominio). */
const MAX_MOVEMENT_QUANTITY = 1_000_000;

/** Entrada de inventario (IN): cantidad entera positiva. */
export const CreateInventoryMovementSchema = z.object({
  productId: z.uuid({ message: 'El ID del producto debe ser un UUID' }),
  saleId: z.uuid({ message: 'El ID de la venta debe ser un UUID' }).optional(),
  quantity: z
    .number({ message: 'La cantidad debe ser un número' })
    .int('La cantidad debe ser un número entero')
    .positive('La cantidad debe ser mayor que cero')
    .min(1, 'La cantidad minima es 1')
    .max(
      MAX_MOVEMENT_QUANTITY,
      `La cantidad no puede superar ${MAX_MOVEMENT_QUANTITY}`,
    ),
});

export type CreateInventoryMovementRequestDto = z.infer<
  typeof CreateInventoryMovementSchema
>;

/**
 * Ajuste de inventario (ADJUSTMENT): stock final deseado (conteo físico).
 * Es absoluto, no un delta; el caso de uso calcula el delta contra el stock
 * actual del producto y registra ese delta en el movimiento.
 */
export const CreateAdjustmentInventoryMovementSchema = z.object({
  productId: z.uuid({ message: 'El ID del producto debe ser un UUID' }),
  targetStock: z
    .number({ message: 'El stock nuevo debe ser un número entero' })
    .int('El stock nuevo debe ser un número entero')
    .min(0, 'El stock nuevo no puede ser negativo')
    .max(
      MAX_MOVEMENT_QUANTITY,
      `El stock nuevo no puede superar ${MAX_MOVEMENT_QUANTITY}`,
    ),
});

export type CreateAdjustmentInventoryMovementRequestDto = z.infer<
  typeof CreateAdjustmentInventoryMovementSchema
>;
