import { Injectable, LoggerService } from '@nestjs/common';
import {
  AppLogger,
  LogData,
  LogLevel,
} from 'src/application/shared/app-logger';

const NEST_EVENT = 'nest.log';

/**
 * Enruta los logs propios de Nest (arranque, rutas, `new Logger(...)` en
 * código heredado, errores no capturados del ExceptionHandler) por el mismo
 * `AppLogger`, para que todo salga en el mismo formato JSON.
 *
 * Convenciones de Nest: `log(message, context?)` y
 * `error(message, stack?, context?)`; el contexto es el último string.
 */
@Injectable()
export class NestLoggerAdapter implements LoggerService {
  constructor(private readonly logger: AppLogger) {}

  log(message: unknown, ...params: unknown[]): void {
    this.forward('info', message, params);
  }

  verbose(message: unknown, ...params: unknown[]): void {
    this.forward('debug', message, params);
  }

  debug(message: unknown, ...params: unknown[]): void {
    this.forward('debug', message, params);
  }

  warn(message: unknown, ...params: unknown[]): void {
    this.forward('warn', message, params);
  }

  fatal(message: unknown, ...params: unknown[]): void {
    this.error(message, ...params);
  }

  error(message: unknown, ...params: unknown[]): void {
    let stack: unknown;
    let context: unknown;
    if (params.length >= 2) {
      [stack, context] = params.slice(-2);
    } else if (params.length === 1) {
      if (looksLikeStack(params[0])) {
        stack = params[0];
      } else {
        context = params[0];
      }
    }

    const data = this.data(message, context);
    if (typeof stack === 'string') {
      data.stack = stack;
    }
    this.logger.error(
      NEST_EVENT,
      data,
      message instanceof Error ? message : undefined,
    );
  }

  private forward(level: LogLevel, message: unknown, params: unknown[]): void {
    const context = params.length > 0 ? params[params.length - 1] : undefined;
    this.logger[level](NEST_EVENT, this.data(message, context));
  }

  private data(message: unknown, context: unknown): LogData {
    const data: LogData = {};
    if (typeof context === 'string' && context.length > 0) {
      data.context = context;
    }
    data.message = message instanceof Error ? message.message : message;
    return data;
  }
}

function looksLikeStack(value: unknown): boolean {
  return typeof value === 'string' && /\n\s+at /.test(value);
}
