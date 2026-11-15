export const DEFAULT_PAGE = 1;
export const DEFAULT_PAGE_SIZE = 50;
export const MAX_PAGE_SIZE = 100;

/** Petición de página de un listado (`page` empieza en 1). */
export interface PageInput {
  page?: number;
  pageSize?: number;
}

/** Respuesta paginada de un listado. `total` = filas que cumplen los filtros. */
export interface PageOutput<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

/** Aplica los valores por defecto (página 1, 50 por página). */
export function resolvePage(input: PageInput): {
  page: number;
  pageSize: number;
} {
  return {
    page: input.page ?? DEFAULT_PAGE,
    pageSize: input.pageSize ?? DEFAULT_PAGE_SIZE,
  };
}
