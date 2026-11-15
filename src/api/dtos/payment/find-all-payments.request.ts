import { z } from 'zod';

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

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

export const FindAllPaymentsSchema = z
  .object({
    cashRegisterId: z
      .uuid({ message: 'El ID de la caja debe ser un UUID' })
      .optional(),
    saleId: z
      .uuid({ message: 'El ID de la venta debe ser un UUID' })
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

export type FindAllPaymentsQueryDto = z.infer<typeof FindAllPaymentsSchema>;
