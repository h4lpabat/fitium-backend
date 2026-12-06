import { z } from 'zod';
import {
  HAS_LETTER_OR_DIGIT_PATTERN,
  MAX_COP_AMOUNT,
  PRODUCT_NAME_PATTERN,
  hasNoControlChars,
  hasNoInvisibleChars,
} from '../shared/validation.constants';

/** Coincide con `name VarChar(120)` y `MIN_NAME_LENGTH` del dominio. */
const MIN_NAME_LENGTH = 2;
const MAX_NAME_LENGTH = 120;

/** Coincide con `MAX_STOCK` del dominio. */
const MAX_STOCK = 1_000_000;

const ProductNameSchema = z
  .string({ message: 'El nombre del producto debe ser una cadena de texto' })
  .trim()
  .min(
    MIN_NAME_LENGTH,
    `El nombre debe tener al menos ${MIN_NAME_LENGTH} caracteres`,
  )
  .max(
    MAX_NAME_LENGTH,
    `El nombre no puede superar los ${MAX_NAME_LENGTH} caracteres`,
  )
  .refine(hasNoControlChars, {
    message: 'El nombre contiene caracteres de control no permitidos',
  })
  .refine(hasNoInvisibleChars, {
    message: 'El nombre contiene caracteres invisibles no permitidos',
  })
  .regex(PRODUCT_NAME_PATTERN, 'El nombre contiene caracteres no permitidos')
  .refine((value) => HAS_LETTER_OR_DIGIT_PATTERN.test(value), {
    message: 'El nombre debe contener al menos una letra o un número',
  });

const ProductPriceSchema = z
  .number({
    message: 'El precio debe ser un número entero en pesos, sin centavos',
  })
  .int('El precio debe ser un número entero en pesos, sin centavos')
  .min(100, 'El precio debe ser mayor que cero')
  .max(MAX_COP_AMOUNT, 'El precio es demasiado alto');

const CategoryIdSchema = z.uuid({
  message: 'El ID de la categoría debe ser un UUID',
});

export const CreateProductSchema = z.object({
  categoryId: CategoryIdSchema,
  name: ProductNameSchema,
  price: ProductPriceSchema,
  // Stock inicial opcional (por defecto 0). Si es > 0 se registra un
  // movimiento IN por esa cantidad en la misma transacción del alta.
  stock: z
    .number({ message: 'El stock debe ser un número entero' })
    .int('El stock debe ser un número entero')
    .min(0, 'El stock no puede ser negativo')
    .max(MAX_STOCK, `El stock no puede superar ${MAX_STOCK} unidades`)
    .default(0),
});

/**
 * PATCH parcial: todos los campos son opcionales, pero se exige al menos uno.
 *
 * `stock` NO es editable aquí: solo cambia mediante movimientos de inventario
 * (POST /inventory-movements/in | /adjustment). Si el cliente lo envía, zod lo
 * descarta (claves desconocidas se eliminan).
 */
export const UpdateProductSchema = z
  .object({
    categoryId: CategoryIdSchema.optional(),
    name: ProductNameSchema.optional(),
    price: ProductPriceSchema.optional(),
  })
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message:
      'Debes enviar al menos uno de estos campos: categoryId, name o price',
  });

export type CreateProductRequestDto = z.infer<typeof CreateProductSchema>;

export type UpdateProductRequestDto = z.infer<typeof UpdateProductSchema>;
