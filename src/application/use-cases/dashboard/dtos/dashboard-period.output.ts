/**
 * Periodo cubierto por una consulta del dashboard.
 *
 * `startDate` y `endDate` son días de calendario de Bogotá (`YYYY-MM-DD`),
 * no instantes: es lo que necesita el frontend para rotular las gráficas.
 */
export interface DashboardPeriodOutput {
  startDate: string;
  endDate: string;
}
