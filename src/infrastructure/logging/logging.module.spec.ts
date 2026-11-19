import {
  BadRequestException,
  CanActivate,
  Controller,
  ExecutionContext,
  Get,
  INestApplication,
  Injectable,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { AppLogger, LogLevel } from 'src/application/shared/app-logger';
import { JsonAppLogger } from './json-app-logger';
import { LoggingModule } from './logging.module';
import { NestLoggerAdapter } from './nest-logger.adapter';

const UUID = /^[0-9a-f-]{36}$/;

/** Simula el JwtAuthGuard: fija `request.user` (TokenPayload) si hay cabecera. */
@Injectable()
class FakeAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    const sub = req.headers['x-test-user'];
    if (sub) {
      req.user = { sub, name: 'n', tokenVersion: 0, typ: 'access' };
    }
    return true;
  }
}

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

@Controller('probe')
class ProbeController {
  constructor(private readonly logger: AppLogger) {}

  @Get('ok')
  async ok() {
    await tick();
    await new Promise((resolve) => setTimeout(resolve, 2));
    this.logger.info('probe.inside', { step: 1 });
    return { ok: true };
  }

  @Get('bad')
  bad() {
    throw new BadRequestException('mal');
  }

  @Get('boom')
  async boom() {
    await tick();
    throw new Error('explotó');
  }
}

describe('LoggingModule (integración HTTP sin BD)', () => {
  let app: INestApplication;
  let lines: { line: string; level: LogLevel }[];

  const entries = () =>
    lines.map(({ line }) => JSON.parse(line) as Record<string, any>);
  const byEvent = (event: string) => entries().filter((e) => e.event === event);

  /** El log de acceso se escribe en 'finish', que puede llegar tras la respuesta. */
  const waitForAccessLog = async (count = 1) => {
    for (let i = 0; i < 50; i++) {
      if (byEvent('http.request.completed').length >= count) return;
      await new Promise((resolve) => setTimeout(resolve, 2));
    }
  };

  beforeEach(async () => {
    lines = [];
    const moduleRef = await Test.createTestingModule({
      imports: [LoggingModule],
      controllers: [ProbeController],
      providers: [{ provide: APP_GUARD, useClass: FakeAuthGuard }],
    })
      .overrideProvider(AppLogger)
      .useValue(
        new JsonAppLogger({
          level: 'debug',
          write: (line, level) => lines.push({ line, level }),
        }),
      )
      .compile();

    app = moduleRef.createNestApplication({ logger: false });
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('provee AppLogger como JsonAppLogger y el adaptador de Nest', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [LoggingModule],
    }).compile();

    expect(moduleRef.get(AppLogger)).toBeInstanceOf(JsonAppLogger);
    expect(moduleRef.get(NestLoggerAdapter)).toBeInstanceOf(NestLoggerAdapter);
    await moduleRef.close();
  });

  describe('x-request-id', () => {
    it('genera uno si no viene y lo devuelve en la cabecera de respuesta', async () => {
      const res = await request(app.getHttpServer()).get('/probe/ok');

      expect(res.status).toBe(200);
      expect(res.headers['x-request-id']).toMatch(UUID);
    });

    it('no adopta el del cliente: devuelve el propio y guarda el del cliente como clientRequestId', async () => {
      const res = await request(app.getHttpServer())
        .get('/probe/ok')
        .set('x-request-id', 'proxy-abc.123');

      expect(res.headers['x-request-id']).toMatch(UUID);
      expect(byEvent('probe.inside')[0]).toMatchObject({
        requestId: res.headers['x-request-id'],
        clientRequestId: 'proxy-abc.123',
      });
    });

    it('lo reemplaza si no es seguro', async () => {
      const res = await request(app.getHttpServer())
        .get('/probe/ok')
        .set('x-request-id', 'a'.repeat(200));

      expect(res.headers['x-request-id']).toMatch(UUID);
    });
  });

  it('los logs del handler (tras varios await) llevan requestId y userId de la petición', async () => {
    const res = await request(app.getHttpServer())
      .get('/probe/ok')
      .set('x-test-user', 'user-42');

    const [inside] = byEvent('probe.inside');
    expect(inside).toMatchObject({
      requestId: res.headers['x-request-id'],
      userId: 'user-42',
      data: { step: 1 },
    });
  });

  it('sin usuario autenticado no hay userId', async () => {
    await request(app.getHttpServer()).get('/probe/ok');
    expect(byEvent('probe.inside')[0]).not.toHaveProperty('userId');
  });

  describe('log de acceso http.request.completed', () => {
    it('200 → info con método, ruta sin query, status y duración', async () => {
      const res = await request(app.getHttpServer())
        .get('/probe/ok?token=secreto&page=2')
        .set('x-test-user', 'user-7');
      await waitForAccessLog();

      const [access] = byEvent('http.request.completed');
      expect(access).toMatchObject({
        level: 'info',
        requestId: res.headers['x-request-id'],
        userId: 'user-7',
        data: { method: 'GET', path: '/probe/ok', statusCode: 200 },
      });
      expect(typeof access.data.durationMs).toBe('number');
      expect(access.data.durationMs).toBeGreaterThanOrEqual(0);
      expect(JSON.stringify(access)).not.toContain('secreto');
    });

    it('4xx → warn', async () => {
      await request(app.getHttpServer()).get('/probe/bad').expect(400);
      await waitForAccessLog();

      expect(byEvent('http.request.completed')[0]).toMatchObject({
        level: 'warn',
        data: { statusCode: 400, path: '/probe/bad' },
      });
    });

    it('5xx → warn (la única línea error de un 5xx es la del filtro, http.server_error)', async () => {
      await request(app.getHttpServer()).get('/probe/boom').expect(500);
      await waitForAccessLog();

      const [access] = byEvent('http.request.completed');
      expect(access).toMatchObject({
        level: 'warn',
        data: { statusCode: 500, path: '/probe/boom' },
      });
      const accessLines = lines.filter(
        ({ line }) => JSON.parse(line).event === 'http.request.completed',
      );
      expect(accessLines[0].level).toBe('warn');
    });

    it('ruta inexistente (404) también se registra', async () => {
      await request(app.getHttpServer()).get('/no-existe').expect(404);
      await waitForAccessLog();

      expect(byEvent('http.request.completed')[0]).toMatchObject({
        level: 'warn',
        data: { statusCode: 404, path: '/no-existe' },
      });
    });

    it('una sola entrada por petición', async () => {
      await request(app.getHttpServer()).get('/probe/ok');
      await request(app.getHttpServer()).get('/probe/bad');
      await waitForAccessLog(2);
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(byEvent('http.request.completed')).toHaveLength(2);
    });

    it('peticiones concurrentes no mezclan requestId', async () => {
      const responses = await Promise.all(
        ['a1', 'b2', 'c3'].map((id) =>
          request(app.getHttpServer())
            .get('/probe/ok')
            .set('x-request-id', id)
            .set('x-test-user', `user-${id}`),
        ),
      );
      await waitForAccessLog(3);

      const ids = responses.map((r) => r.headers['x-request-id']);
      expect(new Set(ids).size).toBe(3);
      for (const entry of byEvent('probe.inside')) {
        expect(entry.userId).toBe(`user-${entry.clientRequestId}`);
      }
      for (const entry of byEvent('http.request.completed')) {
        expect(entry.userId).toBe(`user-${entry.clientRequestId}`);
      }
    });
  });
});
