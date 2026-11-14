import { z } from 'zod';

export const CreateCustomerSchema = z.object({
  firstName: z
    .string()
    .min(3, 'El nombre debe tener al menos 3 caracteres')
    .max(50, 'El nombre debe tener al menos 50 caracteres'),

  lastName: z
    .string()
    .min(3, 'El apellido debe tener al menos 3 caracteres')
    .max(50, 'El apellido debe tener al menos 50 caracteres'),

  email: z.string().optional(),

  phone: z.string().optional(),
});

export type CreateCustomerRequestDto = z.infer<typeof CreateCustomerSchema>;
