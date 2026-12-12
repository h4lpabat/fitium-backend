import { bogotaDayRange, bogotaToday, toDateOnlyString } from './bogota-date';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Colombia es UTC-5 fijo (sin horario de verano desde 1993). Se usa para
 * convertir un instante UTC al día/mes de calendario del negocio sin depender
 * de la zona horaria del servidor ni de ICU.
 */
const BOGOTA_OFFSET_MS = -5 * 60 * 60 * 1000;

/** Periodo por defecto del dashboard: últimos 30 días (incluido hoy). */
export const DEFAULT_DASHBOARD_PERIOD_DAYS = 30;

/** Agrupación de las series temporales del dashboard. */
export type DashboardGranularity = 'day' | 'week' | 'month';

/**
 * Rango de instantes UTC, ambos INCLUSIVOS, que cubre el periodo del
 * dashboard. `start` es el primer milisegundo del periodo y `end` el último.
 */
export interface DashboardRange {
  start: Date;
  end: Date;
}

/** Día de calendario de Bogotá (00:00Z) de un instante UTC. */
function bogotaCalendarDay(instant: Date): Date {
  const shifted = new Date(instant.getTime() + BOGOTA_OFFSET_MS);

  return new Date(
    Date.UTC(
      shifted.getUTCFullYear(),
      shifted.getUTCMonth(),
      shifted.getUTCDate(),
    ),
  );
}

/** `YYYY-MM-DD` del día de calendario de Bogotá de un instante UTC. */
export function bogotaLocalDateKey(instant: Date): string {
  return toDateOnlyString(bogotaCalendarDay(instant));
}

/**
 * Resuelve el rango del dashboard.
 *
 * - Sin fechas: últimos `DEFAULT_DASHBOARD_PERIOD_DAYS` días de calendario de
 *   Bogotá, incluido hoy.
 * - Solo `startDate` o solo `endDate`: el extremo faltante se completa con el
 *   valor por defecto correspondiente.
 *
 * Los DTO ya convierten `YYYY-MM-DD` a los instantes UTC del día de Bogotá
 * (`start` = 00:00, `end` = último ms del día).
 */
export function resolveDashboardRange(
  startDate?: Date,
  endDate?: Date,
): DashboardRange {
  const todayKey = toDateOnlyString(bogotaToday());
  const today = bogotaDayRange(todayKey);

  // `todayKey` sale de `bogotaToday()`, así que el día siempre existe.
  const end = endDate ?? new Date(today!.endExclusive.getTime() - 1);

  // Si solo llega `endDate`, el periodo por defecto termina ahí (no hoy): así
  // consultar un mes pasado no devuelve un rango invertido ni vacío.
  const endDay = bogotaDayRange(bogotaLocalDateKey(end));

  const start =
    startDate ??
    new Date(
      endDay!.start.getTime() - (DEFAULT_DASHBOARD_PERIOD_DAYS - 1) * DAY_MS,
    );

  return { start, end };
}

/** `true` si ambas fechas son válidas y `start <= end`. */
export function isDashboardRangeOrdered(range: DashboardRange): boolean {
  return (
    range?.start instanceof Date &&
    range?.end instanceof Date &&
    !Number.isNaN(range.start.getTime()) &&
    !Number.isNaN(range.end.getTime()) &&
    range.start.getTime() <= range.end.getTime()
  );
}

/**
 * Periodo inmediatamente anterior de igual duración, para comparar KPIs
 * (variación porcentual). Termina 1 ms antes de que empiece el actual.
 */
export function previousDashboardRange(range: DashboardRange): DashboardRange {
  const duration = range.end.getTime() - range.start.getTime() + 1;

  return {
    start: new Date(range.start.getTime() - duration),
    end: new Date(range.start.getTime() - 1),
  };
}

/**
 * Claves (`YYYY-MM-DD` del inicio del bucket) que cubren el rango para la
 * granularidad pedida. Sirven para rellenar con ceros los buckets sin datos y
 * que las gráficas no tengan huecos.
 *
 * - `day`: cada día de calendario.
 * - `week`: lunes de cada semana (mismo criterio que `date_trunc('week')`).
 * - `month`: primer día de cada mes.
 */
export function bucketKeys(
  range: DashboardRange,
  granularity: DashboardGranularity,
): string[] {
  const endDay = bogotaCalendarDay(range.end);
  const cursor = bogotaCalendarDay(range.start);

  if (granularity === 'week') {
    // getUTCDay(): 0 = domingo … 6 = sábado. Días transcurridos desde el lunes.
    const daysSinceMonday = (cursor.getUTCDay() + 6) % 7;
    cursor.setUTCDate(cursor.getUTCDate() - daysSinceMonday);
  } else if (granularity === 'month') {
    cursor.setUTCDate(1);
  }

  const keys: string[] = [];

  while (cursor.getTime() <= endDay.getTime()) {
    keys.push(toDateOnlyString(cursor));

    if (granularity === 'day') {
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    } else if (granularity === 'week') {
      cursor.setUTCDate(cursor.getUTCDate() + 7);
    } else {
      cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    }
  }

  return keys;
}

/** Earliest and latest calendar year the dashboard accepts. */
export const MIN_DASHBOARD_YEAR = 2000;
export const MAX_DASHBOARD_YEAR = 2100;

/** Longest daily series: one (leap) year of zero-filled points. */
export const MAX_DAILY_RANGE_DAYS = 366;

/** Longest range for week/month series and non-series endpoints: 5 years. */
export const MAX_RANGE_DAYS = 5 * 365 + 2;

export type DashboardRangeLimitViolation =
  'YEAR_OUT_OF_BOUNDS' | 'RANGE_TOO_LONG';

/** Inclusive number of Bogota calendar days covered by the range. */
export function dashboardRangeDays(range: DashboardRange): number {
  const firstDay = bogotaCalendarDay(range.start).getTime();
  const lastDay = bogotaCalendarDay(range.end).getTime();

  return Math.round((lastDay - firstDay) / DAY_MS) + 1;
}

/**
 * Checks the size guard of a dashboard range. Without it a single request
 * (e.g. year 0100 to 9999 by day) builds millions of zero-filled points on the
 * event loop and blocks the whole API.
 *
 * - `day` granularity: at most `MAX_DAILY_RANGE_DAYS`.
 * - `week` / `month` / no granularity: at most `MAX_RANGE_DAYS`.
 * - Both ends must fall in Bogota years `MIN_DASHBOARD_YEAR..MAX_DASHBOARD_YEAR`.
 *
 * Assumes an ordered range (`isDashboardRangeOrdered`).
 */
export function dashboardRangeLimitViolation(
  range: DashboardRange,
  granularity?: DashboardGranularity,
): DashboardRangeLimitViolation | null {
  if (
    !isDashboardYearAllowed(range.start) ||
    !isDashboardYearAllowed(range.end)
  ) {
    return 'YEAR_OUT_OF_BOUNDS';
  }

  const maxDays = granularity === 'day' ? MAX_DAILY_RANGE_DAYS : MAX_RANGE_DAYS;

  return dashboardRangeDays(range) > maxDays ? 'RANGE_TOO_LONG' : null;
}

/** `true` if the Bogota calendar year of the instant is within the window. */
export function isDashboardYearAllowed(instant: Date): boolean {
  const year = bogotaCalendarDay(instant).getUTCFullYear();

  return year >= MIN_DASHBOARD_YEAR && year <= MAX_DASHBOARD_YEAR;
}
