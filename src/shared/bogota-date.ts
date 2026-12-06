/**
 * Fechas de calendario en la zona horaria del negocio (America/Bogota).
 *
 * Colombia usa UTC-5 fijo y no tiene horario de verano desde 1993, así que el
 * desfase es constante y no depende de la base de datos ICU de Node ni de la
 * zona horaria del servidor.
 */
const BOGOTA_OFFSET_MS = -5 * 60 * 60 * 1000;

/**
 * Día de calendario actual en Bogotá como `Date` a las 00:00Z.
 *
 * Es la misma convención que usan las fechas `@db.Date` de las membresías:
 * un día se representa con su medianoche UTC. Ejemplos:
 * - 2026-11-14T04:59:59Z (23:59 del 13 en Bogotá) → 2026-11-13T00:00:00Z
 * - 2026-11-14T05:00:00Z (00:00 del 14 en Bogotá) → 2026-11-14T00:00:00Z
 */
export function bogotaToday(now: Date = new Date()): Date {
  const shifted = new Date(now.getTime() + BOGOTA_OFFSET_MS);

  return new Date(
    Date.UTC(
      shifted.getUTCFullYear(),
      shifted.getUTCMonth(),
      shifted.getUTCDate(),
    ),
  );
}

/** `YYYY-MM-DD` de una fecha de calendario normalizada a 00:00Z. */
export function toDateOnlyString(date: Date): string {
  return date.toISOString().slice(0, 10);
}

const DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Intervalo `[start, endExclusive)` de instantes UTC de un día de Bogotá. */
export interface BogotaDayRange {
  start: Date;
  endExclusive: Date;
}

/**
 * Instantes UTC que cubren el día de calendario `YYYY-MM-DD` en Bogotá.
 *
 * - `start`: 00:00 de Bogotá (= 05:00Z del mismo día).
 * - `endExclusive`: 00:00 de Bogotá del día siguiente (= 05:00Z).
 *
 * Devuelve `null` si el texto no es `YYYY-MM-DD` o la fecha no existe en el
 * calendario (`2026-02-30`): `Date.UTC` la desbordaría a marzo sin avisar.
 * No usa la zona horaria del proceso.
 */
export function bogotaDayRange(dateOnly: string): BogotaDayRange | null {
  const match = DATE_ONLY_PATTERN.exec(dateOnly);
  if (match === null) {
    return null;
  }

  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  const day = Number(match[3]);
  const calendarDay = new Date(Date.UTC(year, monthIndex, day));

  if (
    calendarDay.getUTCFullYear() !== year ||
    calendarDay.getUTCMonth() !== monthIndex ||
    calendarDay.getUTCDate() !== day
  ) {
    return null;
  }

  const start = new Date(calendarDay.getTime() - BOGOTA_OFFSET_MS);
  const endExclusive = new Date(
    Date.UTC(year, monthIndex, day + 1) - BOGOTA_OFFSET_MS,
  );

  return { start, endExclusive };
}
