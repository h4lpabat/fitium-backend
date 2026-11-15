import { z } from 'zod';

/**
 * Alta de una membresía. El módulo está deshabilitado por ahora (su controller
 * está comentado), pero el contrato queda validado para cuando se reactive.
 */
export const CreateMembershipSchema = z.object({
  memberId: z.uuid({
    message: 'El ID del miembro debe ser un UUID',
  }),
  planId: z.uuid({
    message: 'El ID del plan debe ser un UUID',
  }),
  startDate: z.coerce.date({
    message: 'La fecha de inicio debe ser una fecha válida',
  }),
});

export type CreateMembershipRequestDto = z.infer<typeof CreateMembershipSchema>;
