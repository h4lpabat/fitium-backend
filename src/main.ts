import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import {
  APP_CREATE_OPTIONS,
  configureApp,
  reportBootstrapFailure,
} from './app.setup';

async function bootstrap() {
  // Configuración compartida con app.setup.spec.ts (prueba de comportamiento):
  // contexto de petición antes de los body-parsers, logger JSON, CORS, pipes.
  const app = await NestFactory.create<NestExpressApplication>(
    AppModule,
    APP_CREATE_OPTIONS,
  );
  configureApp(app);
  await app.listen(3000);
}

bootstrap().catch((error: unknown) => {
  reportBootstrapFailure(error);
  process.exit(1);
});
