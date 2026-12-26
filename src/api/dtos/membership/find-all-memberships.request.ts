import { MembershipStatusEnum } from 'src/domain/enums/membership-status.enum';
import { bogotaDayRange } from 'src/shared/bogota-date';
import { z } from 'zod';
import { paginationFields } from '../shared/pagination';

const ACTIVE_ON_MESSAGE =
  'La fecha de vigencia no es válida (formato AAAA-MM-DD)';
const END_DATE_FROM_MESSAGE =
  'La fecha de vencimiento inicial no es válida (formato AAAA-MM-DD)';

/**
 * Calendar day `YYYY-MM-DD` as a `Date` at 00:00Z, the same convention as the
 * `@db.Date` membership columns. Rejects non-existent days (`2026-02-30`)
 * and anything with a time part.
 */
const calendarDayFilter = (message: string) =>
  z
    .string({ message })
    .trim()
    .transform((value, ctx) => {
      if (bogotaDayRange(value) === null) {
        ctx.addIssue({ code: 'custom', message });
        return z.NEVER;
      }

      return new Date(`${value}T00:00:00.000Z`);
    })
    .optional();

/**
 * `GET /memberships`: filtros opcionales, paginado. `status` es el estado
 * EFECTIVO de hoy (Bogotá): una membresía ACTIVE ya vencida cuenta como
 * EXPIRED. `activeOn` keeps only the memberships covering that calendar
 * day (`startDate <= activeOn < endDate`), excluding CANCELLED memberships
 * and cancelled sales; it cannot be combined with `status=CANCELLED`.
 * `endDateFrom` keeps the memberships with `endDate >= endDateFrom`, with the
 * same exclusions and restriction.
 */
export const FindAllMembershipsSchema = z
  .strictObject({
    customerId: z
      .uuid({ message: 'El ID del cliente debe ser un UUID' })
      .optional(),
    status: z
      .enum(MembershipStatusEnum, {
        message: 'El estado debe ser ACTIVE, EXPIRED o CANCELLED',
      })
      .optional(),
    activeOn: calendarDayFilter(ACTIVE_ON_MESSAGE),
    endDateFrom: calendarDayFilter(END_DATE_FROM_MESSAGE),
    ...paginationFields,
  })
  .refine(
    (query) =>
      query.activeOn === undefined ||
      query.status !== MembershipStatusEnum.CANCELLED,
    {
      message:
        'No se puede filtrar por membresías anuladas en una fecha de vigencia',
      path: ['status'],
    },
  )
  .refine(
    (query) =>
      query.endDateFrom === undefined ||
      query.status !== MembershipStatusEnum.CANCELLED,
    {
      message:
        'No se puede filtrar por membresías anuladas en una fecha de vencimiento',
      path: ['status'],
    },
  );

export type FindAllMembershipsQueryDto = z.infer<
  typeof FindAllMembershipsSchema
>;

/** `GET /memberships/customer/:customerId`: solo paginación. */
export const FindMembershipsByCustomerQuerySchema =
  z.strictObject(paginationFields);

export type FindMembershipsByCustomerQueryDto = z.infer<
  typeof FindMembershipsByCustomerQuerySchema
>;
