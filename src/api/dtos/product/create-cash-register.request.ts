import { z } from 'zod';

export const CreateProductSchema = z.object({
  categoryId: z.uuid(),
  name: z
    .string()
    .min(3, 'El nombre debe tener al menos 3 caracteres')
    .max(120, 'El nombre no puede tener más de 120 caracteres'),
  price: z
    .number()
    .int('El precio debe ser un número entero en pesos, sin centavos')
    .positive('El precio debe ser mayor que cero')
    .max(99_999_999, 'El precio es demasiado alto'),
  stock: z
    .number()
    .int('El stock debe ser un número entero')
    .positive('El stock debe ser mayor que cero')
    .max(1_000_000, 'El stock es demasiado alto'),
});

export const UpdateProductSchema = z.object({
  categoryId: z.uuid().optional(),
  name: z
    .string()
    .min(3, 'El nombre debe tener al menos 3 caracteres')
    .max(120, 'El nombre no puede tener más de 120 caracteres')
    .optional(),
  price: z
    .number()
    .int('El precio debe ser un número entero en pesos, sin centavos')
    .positive('El precio debe ser mayor que cero')
    .max(99_999_999, 'El precio es demasiado alto')
    .optional(),
  stock: z
    .number()
    .int('El stock debe ser un número entero')
    .min(0, 'El stock no puede ser negativo')
    .max(1_000_000, 'El stock es demasiado alto')
    .optional(),
});

export type CreateProductRequestDto = z.infer<typeof CreateProductSchema>;

export type UpdateProductRequestDto = z.infer<typeof UpdateProductSchema>;
