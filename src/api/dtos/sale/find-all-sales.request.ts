import {
  PaymentTypeEnum,
  SaleStatusEnum,
} from 'src/domain/entities/sale.entity';
import { z } from 'zod';
import {
  bogotaDateFilter,
  DATE_RANGE_ORDER_ISSUE,
  isDateRangeOrdered,
} from '../shared/bogota-date-filter';
import { paginationFields } from '../shared/pagination';

const SALE_NUMBER_MESSAGE =
  'El número de venta debe ser un entero mayor que cero';
/** Largest PostgreSQL `integer`. */
const MAX_SALE_NUMBER = 2_147_483_647;

/** `GET /sales`: filtros opcionales del listado de ventas, paginado. */
export const FindAllSalesSchema = z
  .strictObject({
    cashRegisterId: z
      .uuid({ message: 'El ID de la caja debe ser un UUID' })
      .optional(),
    customerId: z
      .uuid({ message: 'El ID del cliente debe ser un UUID' })
      .optional(),
    status: z
      .enum(SaleStatusEnum, {
        message: 'El estado debe ser PAID, PENDING o CANCELLED',
      })
      .optional(),
    paymentType: z
      .enum(PaymentTypeEnum, {
        message: 'El tipo de pago debe ser CASH o INSTALLMENTS',
      })
      .optional(),
    saleNumber: z
      .string({ message: SALE_NUMBER_MESSAGE })
      .regex(/^\d+$/, { message: SALE_NUMBER_MESSAGE })
      .transform(Number)
      .pipe(
        z
          .number()
          .min(1, { message: SALE_NUMBER_MESSAGE })
          .max(MAX_SALE_NUMBER, { message: SALE_NUMBER_MESSAGE }),
      )
      .optional(),
    startDate: bogotaDateFilter('start', 'La fecha inicial no es válida'),
    endDate: bogotaDateFilter('end', 'La fecha final no es válida'),
    ...paginationFields,
  })
  .refine(isDateRangeOrdered, DATE_RANGE_ORDER_ISSUE);

export type FindAllSalesQueryDto = z.infer<typeof FindAllSalesSchema>;
