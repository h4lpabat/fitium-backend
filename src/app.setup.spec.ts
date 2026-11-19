import { Body, Controller, Post } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { AllExceptionsFilter } from './api/interceptors/http-exception.filter';
import { AppLogger, LogLevel } from './application/shared/app-logger';
import { JsonAppLogger } from './infrastructure/logging/json-app-logger';
import { LoggingModule } from './infrastructure/logging/logging.module';
import {
  APP_CREATE_OPTIONS,
  configureApp,
  reportBootstrapFailure,
} from './app.setup';

const UUID = /^[0-9a-f-]{36}$/;

@Controller('echo')
class EchoController {
  constructor(private readonly logger: AppLogger) {}

  @Post()
  echo(@Body() body: unknown) {
    // Tras el body-parser: el contexto de la petición debe seguir vivo.
    this.logger.info('echo.received', { hasBody: body !== undefined });
    return { received: body };
  }
}

/**
 * Arranca una app Nest real con la MISMA configuración que main.ts
 * (`APP_CREATE_OPTIONS` + `configureApp`). AppModule no se puede cargar en
 * Jest (ESM de @nestjs/config): se usa LoggingModule + el filtro global.
 */
describe('configureApp (arranque como main.ts)', () => {
  let app: NestExpressApplication;
  let lines: { line: string; level: LogLevel }[];

  const entries = () =>
    lines.map(({ line }) => JSON.parse(line) as Record<string, any>);
  const byEvent = (event: string) => entries().filter((e) => e.event === event);
  const waitForAccessLog = async () => {
    for (let i = 0; i < 100; i++) {
      if (byEvent('http.request.completed').length > 0) return;
      await new Promise((resolve) => setTimeout(resolve, 2));
    }
  };
  /** Margen para detectar una segunda línea de acceso (doble registro). */
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

  beforeEach(async () => {
    lines = [];
    const moduleRef = await Test.createTestingModule({
      imports: [LoggingModule],
      controllers: [EchoController],
      providers: [{ provide: APP_FILTER, useClass: AllExceptionsFilter }],
    })
      .overrideProvider(AppLogger)
      .useValue(
        new JsonAppLogger({
          level: 'debug',
          write: (line, level) => lines.push({ line, level }),
        }),
      )
      .compile();

    app =
      moduleRef.createNestApplication<NestExpressApplication>(
        APP_CREATE_OPTIONS,
      );
    configureApp(app);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('desactiva el body-parser automático de Nest (se registra después del contexto)', () => {
    expect(APP_CREATE_OPTIONS).toMatchObject({
      bufferLogs: true,
      bodyParser: false,
    });
  });

  it('JSON válido: 201, el log del handler lleva el requestId de la respuesta y hay UNA línea de acceso', async () => {
    const res = await request(app.getHttpServer())
      .post('/echo')
      .send({ a: 1 })
      .expect(201);
    await waitForAccessLog();
    await settle();

    expect(res.body).toMatchObject({
      success: true,
      data: { received: { a: 1 } },
    });
    expect(res.headers['x-request-id']).toMatch(UUID);
    expect(byEvent('echo.received')[0]).toMatchObject({
      requestId: res.headers['x-request-id'],
    });
    expect(byEvent('http.request.completed')).toHaveLength(1);
    expect(byEvent('http.request.completed')[0]).toMatchObject({
      requestId: res.headers['x-request-id'],
      data: { method: 'POST', path: '/echo', statusCode: 201 },
    });
  });

  it('formulario urlencoded sigue funcionando', async () => {
    const res = await request(app.getHttpServer())
      .post('/echo')
      .type('form')
      .send('a=1&b[c]=2')
      .expect(201);

    expect(res.body.data.received).toEqual({ a: '1', b: { c: '2' } });
  });

  it('JSON mal formado: 400 con x-request-id y exactamente una línea de acceso', async () => {
    const res = await request(app.getHttpServer())
      .post('/echo')
      .set('content-type', 'application/json')
      .send('{bad')
      .expect(400);
    await waitForAccessLog();
    await settle();

    expect(res.headers['x-request-id']).toMatch(UUID);
    const access = byEvent('http.request.completed');
    expect(access).toHaveLength(1);
    expect(access[0]).toMatchObject({
      level: 'warn',
      requestId: res.headers['x-request-id'],
      data: { method: 'POST', path: '/echo', statusCode: 400 },
    });
  });

  it('body demasiado grande: mismo status de siempre, con x-request-id, una línea de acceso y el error con requestId', async () => {
    const res = await request(app.getHttpServer())
      .post('/echo')
      .set('content-type', 'application/json')
      .send(JSON.stringify({ big: 'x'.repeat(200 * 1024) }));
    await waitForAccessLog();
    await settle();

    // Contrato existente: PayloadTooLargeError no está mapeado → 500.
    expect(res.status).toBe(500);
    expect(res.headers['x-request-id']).toMatch(UUID);
    const access = byEvent('http.request.completed');
    expect(access).toHaveLength(1);
    expect(access[0]).toMatchObject({
      requestId: res.headers['x-request-id'],
      data: { method: 'POST', path: '/echo', statusCode: 500 },
    });
    expect(byEvent('http.server_error')[0]).toMatchObject({
      level: 'error',
      requestId: res.headers['x-request-id'],
    });
  });
});

describe('reportBootstrapFailure', () => {
  it('escribe UNA línea JSON en stderr con app.bootstrap.failed y el error', () => {
    const err = jest.spyOn(process.stderr, 'write').mockReturnValue(true);
    const out = jest.spyOn(process.stdout, 'write').mockReturnValue(true);
    try {
      reportBootstrapFailure(
        Object.assign(new Error('listen EADDRINUSE :::3000'), {
          code: 'EADDRINUSE',
        }),
      );

      expect(out).not.toHaveBeenCalled();
      expect(err).toHaveBeenCalledTimes(1);
      const written = String(err.mock.calls[0][0]);
      expect(written.endsWith('\n')).toBe(true);
      expect(written.trimEnd()).not.toContain('\n');
      expect(JSON.parse(written)).toMatchObject({
        level: 'error',
        event: 'app.bootstrap.failed',
        error: {
          name: 'Error',
          message: 'listen EADDRINUSE :::3000',
          code: 'EADDRINUSE',
        },
      });
    } finally {
      err.mockRestore();
      out.mockRestore();
    }
  });
});
