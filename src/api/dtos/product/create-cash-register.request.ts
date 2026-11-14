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
  // Stock inicial opcional (por defecto 0). Si es > 0 se registra un
  // movimiento IN por esa cantidad en la misma transacción del alta.
  stock: z
    .number()
    .int('El stock debe ser un número entero')
    .min(0, 'El stock no puede ser negativo')
    .max(1_000_000, 'El stock es demasiado alto')
    .default(0),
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
  // `stock` NO es editable aquí: solo cambia mediante movimientos de
  // inventario (POST /inventory-movements/in | /adjustment). Si el cliente
  // lo envía, zod lo descarta (claves desconocidas se eliminan).
});

export type CreateProductRequestDto = z.infer<typeof CreateProductSchema>;

export type UpdateProductRequestDto = z.infer<typeof UpdateProductSchema>;
