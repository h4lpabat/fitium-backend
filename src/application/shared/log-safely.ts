import { AppLogger, LogData, LogLevel } from './app-logger';

/**
 * Registra un evento de negocio SIN poder romper la operación que lo emite.
 *
 * Los eventos posteriores a un commit (venta registrada, caja cerrada, sesión
 * iniciada...) calculan sus datos con `filter`/`reduce`/`map` sobre el
 * resultado. Si ese cálculo (o el propio logger) lanzara, la operación ya
 * confirmada respondería 500 y el cliente reintentaría: venta duplicada. Por
 * eso los datos se construyen DENTRO de la protección (`buildData` perezosa).
 *
 * - Si `buildData` lanza, el evento se registra igual con `{ dataError }` (el
 *   nombre del error), para no perder la traza.
 * - Si el logger lanza, se ignora.
 * - `error` (opcional) se pasa tal cual al logger.
 */
export function logSafely(
  logger: AppLogger,
  level: LogLevel,
  event: string,
  buildData?: () => LogData,
  error?: unknown,
): void {
  let data: LogData | undefined;
  try {
    data = buildData?.();
  } catch (error) {
    data = { dataError: error instanceof Error ? error.name : 'NonError' };
  }
  try {
    logger[level](event, data, error);
  } catch {
    /* un fallo de logging nunca afecta a la operación */
  }
}
