import { NestApplicationOptions, ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { NextFunction, Request, Response } from 'express';
import { ResponseInterceptor } from './api/interceptors/response.interceptor';
import { AppLogger } from './application/shared/app-logger';
import {
  JsonAppLogger,
  parseLogLevel,
} from './infrastructure/logging/json-app-logger';
import { NestLoggerAdapter } from './infrastructure/logging/nest-logger.adapter';
import { RequestContextMiddleware } from './infrastructure/logging/request-context.middleware';

/**
 * Opciones de `NestFactory.create` (main.ts y app.setup.spec usan las mismas).
 * - bufferLogs: los logs de arranque se retienen hasta que el adaptador JSON
 *   está disponible, así todo sale en el mismo formato.
 * - bodyParser: false: Nest registraría los body-parsers en `init()`, ANTES de
 *   los middlewares de módulo; un JSON mal formado o un body enorme cortaría la
 *   cadena sin x-request-id ni log de acceso. `configureApp` los registra
 *   después del middleware de contexto, con las mismas opciones por defecto.
 */
export const APP_CREATE_OPTIONS: NestApplicationOptions = {
  bufferLogs: true,
  bodyParser: false,
};

/** Configuración HTTP común de la app (antes de `init()`/`listen()`). */
export function configureApp(app: NestExpressApplication): void {
  app.useLogger(app.get(NestLoggerAdapter));

  // 1º: contexto de la petición + log de acceso, para TODAS las peticiones
  // (incluidas las que fallan en CORS o en el body-parser).
  const requestContext = new RequestContextMiddleware(app.get(AppLogger));
  app.use((req: Request, res: Response, next: NextFunction) =>
    requestContext.use(req, res, next),
  );

  app.enableCors();

  // Mismos parsers y límites que Nest registra por defecto (100kb).
  app.useBodyParser('json');
  app.useBodyParser('urlencoded', { extended: true });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  app.useGlobalInterceptors(new ResponseInterceptor());
  // El filtro global de excepciones se registra por DI (APP_FILTER en
  // AppModule) para poder inyectarle el AppLogger.
}

/**
 * Fallo al arrancar (p. ej. BD caída en `onModuleInit`, puerto ocupado): una
 * línea JSON `app.bootstrap.failed` en stderr, sin depender de que la app
 * exista. Nunca lanza.
 */
export function reportBootstrapFailure(error: unknown): void {
  new JsonAppLogger({ level: parseLogLevel(process.env.LOG_LEVEL) }).error(
    'app.bootstrap.failed',
    undefined,
    error,
  );
}
