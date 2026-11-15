import {
  DEFAULT_PAGE,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
} from 'src/application/shared/page';
import { z } from 'zod';

/**
 * Campos de paginación de los listados (`?page=&pageSize=`). La query llega
 * como texto: se convierte a entero. `page` >= 1 (por defecto 1) y
 * `pageSize` 1..100 (por defecto 50).
 */
/** Página máxima aceptada: evita `skip` gigantes (o no seguros) en la BD. */
export const MAX_PAGE = 1_000_000;

export const paginationFields = {
  page: z.coerce
    .number({ message: 'La página debe ser un número' })
    .int({ message: 'La página debe ser un número entero' })
    .min(1, { message: 'La página debe ser mayor o igual a 1' })
    .max(MAX_PAGE, { message: `La página no puede superar ${MAX_PAGE}` })
    .default(DEFAULT_PAGE),
  pageSize: z.coerce
    .number({ message: 'El tamaño de página debe ser un número' })
    .int({ message: 'El tamaño de página debe ser un número entero' })
    .min(1, { message: 'El tamaño de página debe ser al menos 1' })
    .max(MAX_PAGE_SIZE, {
      message: `El tamaño de página no puede superar ${MAX_PAGE_SIZE}`,
    })
    .default(DEFAULT_PAGE_SIZE),
};
