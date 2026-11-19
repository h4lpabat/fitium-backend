import { AppLogger, LogData, LogLevel } from './app-logger';

// Pendiente (rojo): sin protección todavía.
export function logSafely(
  logger: AppLogger,
  level: LogLevel,
  event: string,
  buildData?: () => LogData,
): void {
  logger[level](event, buildData?.());
}
