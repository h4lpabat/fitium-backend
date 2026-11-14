import { z } from 'zod';

export const CreateCategorySchema = z.object({
  name: z
    .string('El nombre de la categoría debe ser una cadena de texto')
    .min(3, 'El nombre debe tener al menos 3 caracteres'),
});

export const UpdateCategorySchema = z.object({
  name: z
    .string('El nombre de la categoría debe ser una cadena de texto')
    .min(3, 'El nombre debe tener al menos 3 caracteres'),
});

export type CreateCategoryRequestDto = z.infer<typeof CreateCategorySchema>;

export type UpdateCategoryRequestDto = z.infer<typeof UpdateCategorySchema>;
