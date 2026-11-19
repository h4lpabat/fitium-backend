import { NestApplicationOptions, ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { ResponseInterceptor } from './api/interceptors/response.interceptor';
import { NestLoggerAdapter } from './infrastructure/logging/nest-logger.adapter';

// Pendiente (rojo): extracción tal cual de main.ts, sin cambios de comportamiento.
export const APP_CREATE_OPTIONS: NestApplicationOptions = { bufferLogs: true };

export function configureApp(app: NestExpressApplication): void {
  app.useLogger(app.get(NestLoggerAdapter));
  app.enableCors();
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalInterceptors(new ResponseInterceptor());
}

export function reportBootstrapFailure(_error: unknown): void {
  /* pendiente */
}
