import { z } from 'zod';
import {
  PlanDurationDaysSchema,
  PlanDurationMonthsSchema,
  PlanNameSchema,
  PlanPriceSchema,
} from './create-membership-plan.request';

/**
 * PATCH parcial: todos los campos son opcionales, pero se exige al menos uno.
 * La duración (días XOR meses) sigue siendo excluyente cuando se envía.
 */
export const UpdateMembershipPlanSchema = z
  .object({
    name: PlanNameSchema.optional(),
    durationDays: PlanDurationDaysSchema.optional(),
    durationMonths: PlanDurationMonthsSchema.optional(),
    price: PlanPriceSchema.optional(),
  })
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message:
      'Debes enviar al menos uno de estos campos: name, durationDays, durationMonths o price',
  })
  .refine(
    (data) =>
      data.durationDays === undefined || data.durationMonths === undefined,
    {
      message: 'El plan debe tener duración en días o en meses, no ambas',
      path: ['durationMonths'],
    },
  );

export type UpdateMembershipPlanRequestDto = z.infer<
  typeof UpdateMembershipPlanSchema
>;
