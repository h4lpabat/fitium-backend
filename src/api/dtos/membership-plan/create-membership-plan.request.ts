import { z } from 'zod';

export const CreateMembershipPlanSchema = z.object({
  name: z.string().min(5, 'El nombre debe tener al menos 5 caracteres'),
  durationDays: z.number().optional(),
  durationMonths: z.number().optional(),
  price: z
    .number()
    .int('El precio debe ser un número entero en pesos, sin centavos')
    .min(3_000, 'El precio mínimo es 3.000')
    .max(1_500_000, 'El precio máximo es 1.500.000'),
});

export type CreateMembershipPlanRequestDto = z.infer<
  typeof CreateMembershipPlanSchema
>;
