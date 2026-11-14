import { z } from 'zod';

export const CreateSaleSchema = z.object({
  cashRegisterId: z.uuid({ message: 'El ID del producto debe ser un UUID' }),
  customerId: z
    .uuid({ message: 'El ID del producto debe ser un UUID' })
    .optional(),

  total: z
    .number()
    .int('El total debe ser un número entero en pesos, sin centavos')
    .positive('El total debe ser mayor que cero')
    .max(99_999_999, 'El total es demasiado alto'),
  pendingBalance: z
    .number()
    .int('El saldo pendiente debe ser un número entero en pesos, sin centavos')
    .positive('El saldo pendiente debe ser mayor que cero')
    .max(99_999_999, 'El saldo pendiente es demasiado alto')
    .optional(),
});

export type CreateSaleRequestDto = z.infer<typeof CreateSaleSchema>;
