import { bogotaDayRange } from 'src/shared/bogota-date';
import { z } from 'zod';

/**
 * Instante ISO 8601 con zona explícita (`Z` o `±HH:MM`). Sin zona, `Date`
 * lo interpretaría con la hora local del servidor, por eso se rechaza.
 */
const ZONED_INSTANT_PATTERN =
  /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;

/**
 * Convierte un filtro de fecha de la query en el instante UTC del límite.
 *
 * - `YYYY-MM-DD`: día de calendario de Bogotá. `start` → 00:00 de Bogotá
 *   (05:00Z); `end` → último milisegundo del día en Bogotá (04:59:59.999Z del
 *   día siguiente). Los repositorios comparan con `lte` sobre columnas
 *   `TIMESTAMP(3)`, así que equivale a "antes de las 00:00 del día siguiente".
 * - Instante ISO con `Z` u offset: se usa tal cual.
 * - Cualquier otra cosa: `null` (fecha inválida).
 */
function parseBoundary(value: string, bound: 'start' | 'end'): Date | null {
  const range = bogotaDayRange(value);
  if (range !== null) {
    return bound === 'start'
      ? range.start
      : new Date(range.endExclusive.getTime() - 1);
  }

  const match = ZONED_INSTANT_PATTERN.exec(value);
  // El día debe existir en el calendario: `Date` desborda `2026-02-30` a marzo.
  if (match === null || bogotaDayRange(match[1]) === null) {
    return null;
  }

  const instant = new Date(value);

  return Number.isNaN(instant.getTime()) ? null : instant;
}

/**
 * Esquema de un filtro de fecha opcional (`startDate` / `endDate`) para los
 * listados. Única fuente de la regla "un día es un día de Bogotá".
 */
export function bogotaDateFilter(bound: 'start' | 'end', message: string) {
  return z
    .string({ message })
    .trim()
    .transform((value, ctx) => {
      const date = parseBoundary(value, bound);
      if (date === null) {
        ctx.addIssue({ code: 'custom', message });
        return z.NEVER;
      }

      return date;
    })
    .optional();
}

/** Mensaje y ruta comunes del rango invertido. */
export const DATE_RANGE_ORDER_ISSUE = {
  message: 'La fecha inicial no puede ser posterior a la fecha final',
  path: ['endDate'],
};

/** `true` si no hay rango completo o si `startDate <= endDate`. */
export function isDateRangeOrdered(data: {
  startDate?: Date;
  endDate?: Date;
}): boolean {
  return (
    data.startDate === undefined ||
    data.endDate === undefined ||
    data.startDate.getTime() <= data.endDate.getTime()
  );
}
