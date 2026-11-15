import { MembershipStatusEnum } from 'src/domain/enums/membership-status.enum';
import { z } from 'zod';
import { paginationFields } from '../shared/pagination';

/**
 * `GET /memberships`: filtros opcionales, paginado. `status` es el estado
 * EFECTIVO de hoy (Bogotá): una membresía ACTIVE ya vencida cuenta como
 * EXPIRED.
 */
export const FindAllMembershipsSchema = z.strictObject({
  customerId: z
    .uuid({ message: 'El ID del cliente debe ser un UUID' })
    .optional(),
  status: z
    .enum(MembershipStatusEnum, {
      message: 'El estado debe ser ACTIVE, EXPIRED o CANCELLED',
    })
    .optional(),
  ...paginationFields,
});

export type FindAllMembershipsQueryDto = z.infer<
  typeof FindAllMembershipsSchema
>;

/** `GET /memberships/customer/:customerId`: solo paginación. */
export const FindMembershipsByCustomerQuerySchema =
  z.strictObject(paginationFields);

export type FindMembershipsByCustomerQueryDto = z.infer<
  typeof FindMembershipsByCustomerQuerySchema
>;
