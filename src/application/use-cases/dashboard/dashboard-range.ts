import { ApplicationError } from 'src/application/errors/application.error';
import { DashboardErrorCode } from 'src/application/errors/dashboard-error-codes';
import {
  bogotaLocalDateKey,
  DashboardGranularity,
  DashboardRange,
  DashboardRangeLimitViolation,
  dashboardRangeLimitViolation,
  isDashboardRangeOrdered,
  MAX_DAILY_RANGE_DAYS,
  MAX_DASHBOARD_YEAR,
  MIN_DASHBOARD_YEAR,
  resolveDashboardRange,
} from 'src/shared/dashboard-period';
import { Result } from 'src/shared/result';
import { DashboardPeriodOutput } from './dtos/dashboard-period.output';

/** Rango pedido al dashboard (`YYYY-MM-DD` ya convertido a instantes UTC). */
export interface DashboardRangeInput {
  startDate?: Date;
  endDate?: Date;
}

/** User-facing (Spanish) messages of the range size guard. */
export const DASHBOARD_RANGE_MESSAGES = {
  DAILY_RANGE_TOO_LONG: `El rango diario no puede superar ${MAX_DAILY_RANGE_DAYS} días`,
  RANGE_TOO_LONG: 'El rango no puede superar 5 años',
  YEAR_OUT_OF_BOUNDS: `Las fechas deben estar entre los años ${MIN_DASHBOARD_YEAR} y ${MAX_DASHBOARD_YEAR}`,
} as const;

/** Spanish message for a range limit violation (shared with the HTTP DTOs). */
export function rangeLimitMessage(
  violation: DashboardRangeLimitViolation,
  granularity?: DashboardGranularity,
): string {
  if (violation === 'YEAR_OUT_OF_BOUNDS') {
    return DASHBOARD_RANGE_MESSAGES.YEAR_OUT_OF_BOUNDS;
  }

  return granularity === 'day'
    ? DASHBOARD_RANGE_MESSAGES.DAILY_RANGE_TOO_LONG
    : DASHBOARD_RANGE_MESSAGES.RANGE_TOO_LONG;
}

/**
 * Resolves the range (defaulting to the last 30 days) and validates it:
 * - `DASHBOARD_INVALID_RANGE` if `start > end`.
 * - `DASHBOARD_DATE_OUT_OF_BOUNDS` if a date is outside 2000..2100.
 * - `DASHBOARD_RANGE_TOO_LONG` if it exceeds 366 days (`day`) or 5 years.
 *
 * The DTOs apply the same limits, but only to the dates actually sent: a
 * missing end defaults to today here, so the guard must be repeated.
 */
export function resolveRange(
  input: DashboardRangeInput,
  granularity?: DashboardGranularity,
): Result<DashboardRange, ApplicationError> {
  const range = resolveDashboardRange(input.startDate, input.endDate);

  if (!isDashboardRangeOrdered(range)) {
    return Result.fail(
      ApplicationError.validation(
        'La fecha inicial no puede ser posterior a la fecha final',
        DashboardErrorCode.INVALID_RANGE,
      ),
    );
  }

  const violation = dashboardRangeLimitViolation(range, granularity);
  if (violation !== null) {
    return Result.fail(
      ApplicationError.validation(
        rangeLimitMessage(violation, granularity),
        violation === 'YEAR_OUT_OF_BOUNDS'
          ? DashboardErrorCode.DATE_OUT_OF_BOUNDS
          : DashboardErrorCode.RANGE_TOO_LONG,
      ),
    );
  }

  return Result.ok(range);
}

/** Fechas `YYYY-MM-DD` de Bogotá que representan el rango en la respuesta. */
export function periodOutput(range: DashboardRange): DashboardPeriodOutput {
  return {
    startDate: bogotaLocalDateKey(range.start),
    endDate: bogotaLocalDateKey(range.end),
  };
}

/**
 * Variación porcentual redondeada a 2 decimales. `null` cuando no hay base de
 * comparación (periodo anterior en 0): un "+∞%" no es útil en una tarjeta.
 */
export function percentChange(
  current: number,
  previous: number,
): number | null {
  if (previous === 0) {
    return null;
  }

  return Math.round(((current - previous) / previous) * 10_000) / 100;
}
