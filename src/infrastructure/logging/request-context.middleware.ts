import { Injectable, NestMiddleware } from '@nestjs/common';
import { Request, Response } from 'express';
import { AppLogger, LogData } from 'src/application/shared/app-logger';
import {
  createRequestContext,
  REQUEST_ID_HEADER,
  RequestContextStore,
  runWithRequestContext,
} from './request-context';

/** Contexto ya asignado a la petición (por una pasada anterior). */
const CONTEXT = Symbol('requestContext');
type RequestWithContext = Request & { [CONTEXT]?: RequestContextStore };

/**
 * Primer eslabón de cada petición HTTP (main.ts lo registra con `app.use`
 * ANTES de los body-parsers, ver app.setup.ts):
 * 1. Genera el `requestId` (UUID propio; el `x-request-id` del cliente, si es
 *    seguro, queda como `clientRequestId`) y lo devuelve en la respuesta.
 * 2. Ejecuta el resto de la cadena (guards, interceptores, handler, filtro de
 *    excepciones) dentro del contexto AsyncLocalStorage de la petición.
 * 3. Escribe UNA entrada de acceso al terminar la respuesta.
 *
 * Por qué middleware y no interceptor: el interceptor no se ejecuta si falla
 * un guard (401/403), ni para rutas inexistentes (404), y no ve el status que
 * fija el filtro de excepciones. `res.on('finish')` cubre todos los casos.
 *
 * Idempotente: LoggingModule también lo registra en sus rutas (para las apps
 * de prueba que no usan configureApp). En la segunda pasada sobre la misma
 * petición no crea otro contexto ni otra línea de acceso: solo vuelve a entrar
 * en el contexto existente, lo que además lo restaura tras el body-parser
 * (cuyos callbacks de stream pueden no conservar el AsyncLocalStorage).
 */
@Injectable()
export class RequestContextMiddleware implements NestMiddleware {
  constructor(private readonly logger: AppLogger) {}

  use(req: Request, res: Response, next: (error?: unknown) => void): void {
    const tagged = req as RequestWithContext;
    const existing = tagged[CONTEXT];
    if (existing) {
      runWithRequestContext(existing, () => next());
      return;
    }

    const store = createRequestContext(req.headers[REQUEST_ID_HEADER]);
    tagged[CONTEXT] = store;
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
      // Sin cabecera enviada no hubo respuesta: res.statusCode sería el 200
      // por defecto, no un status real.
      const responseSent = res.headersSent === true;
      this.logger.warn('http.request.aborted', {
        ...data,
        statusCode: responseSent ? res.statusCode : null,
        responseSent,
      });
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
