import { MembershipStatusEnum } from 'src/domain/enums/membership-status.enum';
import { z } from 'zod';

/**
 * `GET /memberships`: filtros opcionales. `status` es el estado EFECTIVO de
 * hoy (Bogotá): una membresía ACTIVE ya vencida cuenta como EXPIRED.
 */
export const FindAllMembershipsSchema = z.object({
  customerId: z
    .uuid({ message: 'El ID del cliente debe ser un UUID' })
    .optional(),
  status: z
    .enum(MembershipStatusEnum, {
      message: 'El estado debe ser ACTIVE, EXPIRED o CANCELLED',
    })
    .optional(),
});

export type FindAllMembershipsQueryDto = z.infer<
  typeof FindAllMembershipsSchema
>;
