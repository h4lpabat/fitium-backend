import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { ValidationPipe } from '@nestjs/common';
import { ResponseInterceptor } from './api/interceptors/response.interceptor';
import { NestLoggerAdapter } from './infrastructure/logging/nest-logger.adapter';

async function bootstrap() {
  // bufferLogs: los logs de arranque se retienen hasta que el adaptador JSON
  // está disponible, así todo sale en el mismo formato.
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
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
  // El filtro global de excepciones se registra por DI (APP_FILTER en
  // AppModule) para poder inyectarle el AppLogger.
  await app.listen(3000);
}
bootstrap();
