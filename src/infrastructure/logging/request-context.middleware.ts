import { Injectable, NestMiddleware } from '@nestjs/common';
import { Request, Response } from 'express';
import { AppLogger, LogData } from 'src/application/shared/app-logger';
import {
  REQUEST_ID_HEADER,
  RequestContextStore,
  resolveRequestId,
  runWithRequestContext,
} from './request-context';

/**
 * Primer eslabón de cada petición HTTP:
 * 1. Resuelve el `x-request-id` (entrante seguro o UUID nuevo) y lo devuelve
 *    en la respuesta.
 * 2. Ejecuta el resto de la cadena (guards, interceptores, handler, filtro de
 *    excepciones) dentro del contexto AsyncLocalStorage de la petición.
 * 3. Escribe UNA entrada de acceso al terminar la respuesta.
 *
 * Por qué middleware y no interceptor: el interceptor no se ejecuta si falla
 * un guard (401/403), ni para rutas inexistentes (404), y no ve el status que
 * fija el filtro de excepciones. `res.on('finish')` cubre todos los casos.
 */
@Injectable()
export class RequestContextMiddleware implements NestMiddleware {
  constructor(private readonly logger: AppLogger) {}

  use(req: Request, res: Response, next: (error?: unknown) => void): void {
    const store: RequestContextStore = {
      requestId: resolveRequestId(req.headers[REQUEST_ID_HEADER]),
    };
    res.setHeader(REQUEST_ID_HEADER, store.requestId);

    const startedAt = process.hrtime.bigint();
    let logged = false;
    const logAccess = (aborted: boolean) => {
      if (logged) {
        return;
      }
      logged = true;
      try {
        // Los eventos del socket no garantizan conservar el contexto: se
        // restaura el de esta petición (el mismo objeto, con userId si lo hay).
        runWithRequestContext(store, () =>
          this.writeAccessLog(req, res, startedAt, aborted),
        );
      } catch {
        /* un fallo de logging no puede afectar a la respuesta */
      }
    };

    res.once('finish', () => logAccess(false));
    res.once('close', () => logAccess(!res.writableFinished));

    runWithRequestContext(store, () => next());
  }

  private writeAccessLog(
    req: Request,
    res: Response,
    startedAt: bigint,
    aborted: boolean,
  ): void {
    const durationNs = process.hrtime.bigint() - startedAt;
    const data: LogData = {
      method: req.method,
      path: pathWithoutQuery(req.originalUrl ?? req.url),
      statusCode: res.statusCode,
      durationMs: Math.round(Number(durationNs) / 1e4) / 100,
    };

    if (aborted) {
      this.logger.warn('http.request.aborted', data);
      return;
    }

    const event = 'http.request.completed';
    // 5xx también en warn: la línea error de un 5xx es `http.server_error`
    // (filtro de excepciones), con el stack y el mismo requestId.
    if (res.statusCode >= 400) {
      this.logger.warn(event, data);
    } else {
      this.logger.info(event, data);
    }
  }
}

function pathWithoutQuery(url: string | undefined): string {
  if (!url) {
    return '';
  }
  const queryStart = url.indexOf('?');
  return queryStart === -1 ? url : url.slice(0, queryStart);
}
