import { z } from 'zod';
import {
  bogotaDateFilter,
  DATE_RANGE_ORDER_ISSUE,
  isDateRangeOrdered,
} from '../shared/bogota-date-filter';

export const FindAllPaymentsSchema = z
  .strictObject({
    cashRegisterId: z
      .uuid({ message: 'El ID de la caja debe ser un UUID' })
      .optional(),
    saleId: z
      .uuid({ message: 'El ID de la venta debe ser un UUID' })
      .optional(),
    startDate: bogotaDateFilter('start', 'La fecha inicial no es válida'),
    endDate: bogotaDateFilter('end', 'La fecha final no es válida'),
  })
  .refine(isDateRangeOrdered, DATE_RANGE_ORDER_ISSUE);

export type FindAllPaymentsQueryDto = z.infer<typeof FindAllPaymentsSchema>;
