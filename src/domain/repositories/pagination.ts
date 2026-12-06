/** Página pedida a un repositorio: `page` >= 1, `pageSize` 1..100. */
export interface PageRequest {
  page: number;
  pageSize: number;
}

/** Filas de una página y total de filas que cumplen los filtros. */
export interface PageSlice<T> {
  items: T[];
  total: number;
}
