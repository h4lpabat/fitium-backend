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
