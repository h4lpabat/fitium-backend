import { AppLogger, LogData, LogLevel } from '../app-logger';

export interface LoggedEntry {
  level: LogLevel;
  event: string;
  data: LogData | undefined;
  error: unknown;
}

/**
 * Doble de pruebas de `AppLogger`: guarda cada entrada en memoria para poder
 * afirmar sobre ella. Sin dependencias de Jest (se puede usar en cualquier
 * spec y compila con el resto del código).
 *
 * Uso típico:
 *   const logger = new FakeAppLogger();
 *   const useCase = new RegisterSaleUseCase(uow, logger);
 *   ...
 *   expect(logger.find('sale.registered')?.data).toEqual({ saleId: 's1' });
 */
export class FakeAppLogger extends AppLogger {
  readonly entries: LoggedEntry[] = [];
  private failure: Error | undefined;

  /**
   * A partir de ahora cada llamada registra la entrada y LUEGO lanza `error`
   * (simula un logger roto) para probar que una operación no depende de él.
   */
  breakWith(error: Error): void {
    this.failure = error;
  }

  debug(event: string, data?: LogData, error?: unknown): void {
    this.record('debug', event, data, error);
  }

  info(event: string, data?: LogData, error?: unknown): void {
    this.record('info', event, data, error);
  }

  warn(event: string, data?: LogData, error?: unknown): void {
    this.record('warn', event, data, error);
  }

  error(event: string, data?: LogData, error?: unknown): void {
    this.record('error', event, data, error);
  }

  /** Primera entrada con ese evento. */
  find(event: string): LoggedEntry | undefined {
    return this.entries.find((entry) => entry.event === event);
  }

  /** Todas las entradas con ese evento, en orden. */
  findAll(event: string): LoggedEntry[] {
    return this.entries.filter((entry) => entry.event === event);
  }

  has(event: string): boolean {
    return this.find(event) !== undefined;
  }

  byLevel(level: LogLevel): LoggedEntry[] {
    return this.entries.filter((entry) => entry.level === level);
  }

  /** Nombres de evento en orden de registro. */
  events(): string[] {
    return this.entries.map((entry) => entry.event);
  }

  clear(): void {
    this.entries.length = 0;
  }

  private record(
    level: LogLevel,
    event: string,
    data: LogData | undefined,
    error: unknown,
  ): void {
    this.entries.push({ level, event, data, error });
    if (this.failure) {
      throw this.failure;
    }
  }
}
