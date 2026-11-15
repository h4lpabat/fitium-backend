import {
  PaymentTypeEnum,
  SaleStatusEnum,
} from 'src/domain/entities/sale.entity';
import { z } from 'zod';

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/*
 * Mismo criterio que `GET /payments`: una fecha `YYYY-MM-DD` se interpreta
 * como el día completo en UTC (00:00Z a 23:59:59.999Z). Ver el informe de la
 * ola: el día de Bogotá va de 05:00Z a 04:59:59.999Z del día siguiente.
 */
function toStartOfDay(value: unknown): unknown {
  if (typeof value === 'string' && DATE_ONLY_PATTERN.test(value.trim())) {
    return new Date(`${value.trim()}T00:00:00.000Z`);
  }

  return value;
}

function toEndOfDay(value: unknown): unknown {
  if (typeof value === 'string' && DATE_ONLY_PATTERN.test(value.trim())) {
    return new Date(`${value.trim()}T23:59:59.999Z`);
  }

  return value;
}

/** `GET /sales`: filtros opcionales del listado de ventas. */
export const FindAllSalesSchema = z
  .object({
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
    startDate: z.preprocess(
      toStartOfDay,
      z.coerce.date({ message: 'La fecha inicial no es válida' }).optional(),
    ),
    endDate: z.preprocess(
      toEndOfDay,
      z.coerce.date({ message: 'La fecha final no es válida' }).optional(),
    ),
  })
  .refine(
    (data) =>
      data.startDate === undefined ||
      data.endDate === undefined ||
      data.startDate.getTime() <= data.endDate.getTime(),
    {
      message: 'La fecha inicial no puede ser posterior a la fecha final',
      path: ['endDate'],
    },
  );

export type FindAllSalesQueryDto = z.infer<typeof FindAllSalesSchema>;
