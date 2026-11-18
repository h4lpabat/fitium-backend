import {
  ArgumentsHost,
  BadRequestException,
  Controller,
  Get,
  INestApplication,
} from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { ApplicationError } from 'src/application/errors/application.error';
import { AppLogger } from 'src/application/shared/app-logger';
import { FakeAppLogger } from 'src/application/shared/testing/fake-app-logger';
import { RepositoryError } from 'src/domain/errors/repository.error';
import { JsonAppLogger } from 'src/infrastructure/logging/json-app-logger';
import { LoggingModule } from 'src/infrastructure/logging/logging.module';
import { AllExceptionsFilter } from './http-exception.filter';

function run(exception: unknown, url = '/sales?page=2') {
  const logger = new FakeAppLogger();
  const response = {
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
  };
  const host = {
    switchToHttp: () => ({
      getResponse: () => response,
      getRequest: () => ({ url, originalUrl: url, method: 'POST' }),
    }),
  } as unknown as ArgumentsHost;

  new AllExceptionsFilter(logger).catch(exception, host);

  return {
    logger,
    status: response.status.mock.calls[0][0] as number,
    body: response.json.mock.calls[0][0] as Record<string, unknown>,
  };
}

describe('AllExceptionsFilter: logging', () => {
  it('bug no controlado (500) → error http.unhandled_error con el error original', () => {
    const boom = new TypeError('cannot read x of undefined');

    const { logger, status, body } = run(boom);

    expect(status).toBe(500);
    expect(body.message).toBe('Error interno del servidor');
    expect(logger.entries).toEqual([
      {
        level: 'error',
        event: 'http.unhandled_error',
        data: {
          method: 'POST',
          path: '/sales',
          statusCode: 500,
          code: 'INTERNAL_ERROR',
        },
        error: boom,
      },
    ]);
  });

  it('503 de infraestructura → error con el ApplicationError (su causa la serializa el logger)', () => {
    const appError = ApplicationError.infrastructure(
      'BD no disponible',
      'DEPENDENCY_UNAVAILABLE',
      RepositoryError.unavailable('ECONNREFUSED'),
    );

    const { logger, status } = run(appError);

    expect(status).toBe(503);
    expect(logger.find('http.unhandled_error')).toMatchObject({
      level: 'error',
      data: { statusCode: 503, code: 'DEPENDENCY_UNAVAILABLE' },
      error: appError,
    });
  });

  it.each([
    ['ApplicationError 404', ApplicationError.notFound('no existe')],
    ['ApplicationError 409', ApplicationError.conflict('choque')],
    ['HttpException 400', new BadRequestException('mal')],
  ])('%s → no se registra aquí (lo cubre el log de acceso)', (_l, error) => {
    const { logger, status } = run(error);
    expect(status).toBeLessThan(500);
    expect(logger.entries).toEqual([]);
  });

  it('el cuerpo de respuesta no cambia (sin requestId ni datos internos)', () => {
    const { body } = run(new Error('secreto interno'));

    expect(Object.keys(body).sort()).toEqual(
      [
        'success',
        'statusCode',
        'code',
        'message',
        'details',
        'timestamp',
        'path',
      ].sort(),
    );
    expect(body.path).toBe('/sales?page=2');
    expect(JSON.stringify(body)).not.toContain('secreto interno');
  });
});

@Controller('f')
class BoomController {
  @Get('boom')
  boom() {
    throw new Error('explotó');
  }
}

describe('AllExceptionsFilter registrado por DI (APP_FILTER) con LoggingModule', () => {
  let app: INestApplication;
  let lines: string[];

  beforeEach(async () => {
    lines = [];
    const moduleRef = await Test.createTestingModule({
      imports: [LoggingModule],
      controllers: [BoomController],
      providers: [{ provide: APP_FILTER, useClass: AllExceptionsFilter }],
    })
      .overrideProvider(AppLogger)
      .useValue(new JsonAppLogger({ write: (line) => lines.push(line) }))
      .compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.init();
  });

  afterEach(() => app.close());

  it('500: cuerpo del contrato + línea http.unhandled_error con requestId y stack', async () => {
    const res = await request(app.getHttpServer()).get('/f/boom').expect(500);

    expect(res.body).toMatchObject({
      success: false,
      statusCode: 500,
      code: 'INTERNAL_ERROR',
      message: 'Error interno del servidor',
      path: '/f/boom',
    });
    expect(res.body).not.toHaveProperty('requestId');

    const entry = lines
      .map((line) => JSON.parse(line))
      .find((e) => e.event === 'http.unhandled_error');
    expect(entry).toMatchObject({
      level: 'error',
      requestId: res.headers['x-request-id'],
      data: { statusCode: 500, code: 'INTERNAL_ERROR', path: '/f/boom' },
      error: { name: 'Error', message: 'explotó' },
    });
    expect(entry.error.stack).toContain('explotó');
  });
});
