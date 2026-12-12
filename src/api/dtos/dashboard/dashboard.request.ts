import {
  DEFAULT_DASHBOARD_LIMIT,
  DEFAULT_EXPIRING_SOON_DAYS,
  DEFAULT_LOW_STOCK_THRESHOLD,
  MAX_DASHBOARD_LIMIT,
} from 'src/application/use-cases/dashboard/dashboard.constants';
import { rangeLimitMessage } from 'src/application/use-cases/dashboard/dashboard-range';
import {
  DashboardGranularity,
  dashboardRangeLimitViolation,
  isDashboardYearAllowed,
} from 'src/shared/dashboard-period';
import { z } from 'zod';
import {
  bogotaDateFilter,
  DATE_RANGE_ORDER_ISSUE,
  isDateRangeOrdered,
} from '../shared/bogota-date-filter';

/**
 * `GET /dashboard/*`: filtros de fecha opcionales. Sin fechas, el caso de uso
 * usa los últimos 30 días de calendario de Bogotá.
 */
const rangeFields = {
  startDate: bogotaDateFilter('start', 'La fecha inicial no es válida'),
  endDate: bogotaDateFilter('end', 'La fecha final no es válida'),
};

/**
 * Size guard on the dates actually sent (D1): years 2000..2100 and at most
 * 366 days for `day` series or 5 years otherwise. A missing end defaults to
 * today in the use case, which repeats the guard on the resolved range.
 */
function checkRangeLimits(
  data: {
    startDate?: Date;
    endDate?: Date;
    granularity?: DashboardGranularity;
  },
  ctx: z.RefinementCtx,
): void {
  for (const field of ['startDate', 'endDate'] as const) {
    const date = data[field];
    if (date !== undefined && !isDashboardYearAllowed(date)) {
      ctx.addIssue({
        code: 'custom',
        message: rangeLimitMessage('YEAR_OUT_OF_BOUNDS'),
        path: [field],
      });
      return;
    }
  }

  if (data.startDate === undefined || data.endDate === undefined) {
    return;
  }

  const violation = dashboardRangeLimitViolation(
    { start: data.startDate, end: data.endDate },
    data.granularity,
  );
  if (violation !== null) {
    ctx.addIssue({
      code: 'custom',
      message: rangeLimitMessage(violation, data.granularity),
      path: ['endDate'],
    });
  }
}

export const DashboardRangeSchema = z
  .strictObject({ ...rangeFields })
  .refine(isDateRangeOrdered, DATE_RANGE_ORDER_ISSUE)
  .superRefine(checkRangeLimits);

export type DashboardRangeQueryDto = z.infer<typeof DashboardRangeSchema>;

/** Series temporales: rango + granularidad (`day` por defecto). */
export const DashboardSeriesSchema = z
  .strictObject({
    ...rangeFields,
    granularity: z
      .enum(['day', 'week', 'month'], {
        message: 'La granularidad debe ser day, week o month',
      })
      .default('day'),
  })
  .refine(isDateRangeOrdered, DATE_RANGE_ORDER_ISSUE)
  .superRefine(checkRangeLimits);

export type DashboardSeriesQueryDto = z.infer<typeof DashboardSeriesSchema>;

/** `GET /dashboard/top-products`: rango + cantidad de filas. */
export const DashboardTopProductsSchema = z
  .strictObject({
    ...rangeFields,
    limit: z.coerce
      .number({ message: 'El límite debe ser un número' })
      .int({ message: 'El límite debe ser un número entero' })
      .min(1, { message: 'El límite debe ser al menos 1' })
      .max(MAX_DASHBOARD_LIMIT, {
        message: `El límite no puede superar ${MAX_DASHBOARD_LIMIT}`,
      })
      .default(DEFAULT_DASHBOARD_LIMIT),
  })
  .refine(isDateRangeOrdered, DATE_RANGE_ORDER_ISSUE)
  .superRefine(checkRangeLimits);

export type DashboardTopProductsQueryDto = z.infer<
  typeof DashboardTopProductsSchema
>;

/**
 * `GET /dashboard/stock`: umbral de "stock bajo" y filas de la lista.
 * `threshold` es el máximo de unidades que se considera stock bajo
 * (1..threshold; los agotados se cuentan aparte).
 */
export const DashboardStockSchema = z.strictObject({
  threshold: z.coerce
    .number({ message: 'El umbral debe ser un número' })
    .int({ message: 'El umbral debe ser un número entero' })
    .min(1, { message: 'El umbral debe ser al menos 1' })
    .max(10_000, { message: 'El umbral no puede superar 10000' })
    .default(DEFAULT_LOW_STOCK_THRESHOLD),
  limit: z.coerce
    .number({ message: 'El límite debe ser un número' })
    .int({ message: 'El límite debe ser un número entero' })
    .min(1, { message: 'El límite debe ser al menos 1' })
    .max(100, { message: 'El límite no puede superar 100' })
    .default(20),
});

export type DashboardStockQueryDto = z.infer<typeof DashboardStockSchema>;

/** `GET /dashboard/memberships`: rango + ventana de "próximas a vencer". */
export const DashboardMembershipsSchema = z
  .strictObject({
    ...rangeFields,
    expiringDays: z.coerce
      .number({ message: 'Los días para vencer deben ser un número' })
      .int({ message: 'Los días para vencer deben ser un entero' })
      .min(1, { message: 'Los días para vencer deben ser al menos 1' })
      .max(365, { message: 'Los días para vencer no pueden superar 365' })
      .default(DEFAULT_EXPIRING_SOON_DAYS),
  })
  .refine(isDateRangeOrdered, DATE_RANGE_ORDER_ISSUE)
  .superRefine(checkRangeLimits);

export type DashboardMembershipsQueryDto = z.infer<
  typeof DashboardMembershipsSchema
>;
