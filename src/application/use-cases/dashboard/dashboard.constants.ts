/**
 * Valores por defecto del dashboard. Se comparten entre el resumen y los
 * endpoints de inventario/membresías para que los umbrales no diverjan.
 */

/** Un producto activo con 1..N unidades se considera con stock bajo. */
export const DEFAULT_LOW_STOCK_THRESHOLD = 5;

/** Ventana (días) para considerar una membresía "próxima a vencer". */
export const DEFAULT_EXPIRING_SOON_DAYS = 7;

/** Número de filas de los rankings (productos, stock bajo). */
export const DEFAULT_DASHBOARD_LIMIT = 10;
export const MAX_DASHBOARD_LIMIT = 50;
