import { ApplicationError } from 'src/application/errors/application.error';
import { DashboardErrorCode } from 'src/application/errors/dashboard-error-codes';
import {
  bogotaLocalDateKey,
  DashboardRange,
  isDashboardRangeOrdered,
  resolveDashboardRange,
} from 'src/shared/dashboard-period';
import { Result } from 'src/shared/result';
import { DashboardPeriodOutput } from './dtos/dashboard-period.output';

/** Rango pedido al dashboard (`YYYY-MM-DD` ya convertido a instantes UTC). */
export interface DashboardRangeInput {
  startDate?: Date;
  endDate?: Date;
}

/**
 * Resuelve el rango (con los valores por defecto de "últimos 30 días") y
 * valida el orden. Devuelve `DASHBOARD_INVALID_RANGE` si `start > end`.
 */
export function resolveRange(
  input: DashboardRangeInput,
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
