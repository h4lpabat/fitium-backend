import { Global, MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { AppLogger } from 'src/application/shared/app-logger';
import { JsonAppLogger, parseLogLevel } from './json-app-logger';
import { NestLoggerAdapter } from './nest-logger.adapter';
import { RequestContextMiddleware } from './request-context.middleware';
import { RequestUserContextInterceptor } from './request-user-context.interceptor';

/**
 * Logging estructurado (global): cualquier proveedor puede inyectar
 * `AppLogger` sin importar este módulo.
 *
 * - `AppLogger` → JsonAppLogger (umbral por `LOG_LEVEL`, por defecto info).
 * - `NestLoggerAdapter`: para `app.useLogger(...)` en main.ts.
 * - Middleware de contexto + log de acceso en todas las rutas.
 * - Interceptor global que añade el userId al contexto tras el guard JWT.
 */
@Global()
@Module({
  providers: [
    {
      provide: AppLogger,
      useFactory: () =>
        new JsonAppLogger({ level: parseLogLevel(process.env.LOG_LEVEL) }),
    },
    NestLoggerAdapter,
    { provide: APP_INTERCEPTOR, useClass: RequestUserContextInterceptor },
  ],
  exports: [AppLogger, NestLoggerAdapter],
})
export class LoggingModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestContextMiddleware).forRoutes('*');
  }
}
