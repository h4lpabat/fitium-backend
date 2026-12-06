import { ApplicationError } from 'src/application/errors/application.error';
import { AppLogger, LogLevel } from 'src/application/shared/app-logger';
import { fromRepositoryError } from 'src/application/errors/error.mapper';
import { RepositoryError } from 'src/domain/errors/repository.error';
import { mapPrismaError } from 'src/infrastructure/persistence/prisma/prisma-error.mapper';
import {
  JsonAppLogger,
  MAX_LINE_BYTES,
  parseLogLevel,
} from './json-app-logger';
import { runWithRequestContext } from './request-context';

const NOW = new Date('2026-11-18T15:04:05.678Z');

function setup(level: LogLevel = 'debug') {
  const lines: { line: string; level: LogLevel }[] = [];
  const logger = new JsonAppLogger({
    level,
    now: () => NOW,
    write: (line, lineLevel) => lines.push({ line, level: lineLevel }),
  });
  const parsed = () =>
    lines.map(({ line }) => JSON.parse(line) as Record<string, any>);
  return { logger, lines, parsed };
}

describe('JsonAppLogger', () => {
  it('implementa el puerto AppLogger', () => {
    expect(setup().logger).toBeInstanceOf(AppLogger);
  });

  it('escribe una línea JSON por entrada con timestamp ISO UTC, nivel, evento y datos', () => {
    const { logger, lines, parsed } = setup();

    logger.info('sale.registered', { saleId: 's-1', total: 25000 });

    expect(lines).toHaveLength(1);
    expect(lines[0].line).not.toContain('\n');
    expect(lines[0].level).toBe('info');
    expect(parsed()[0]).toEqual({
      timestamp: '2026-11-18T15:04:05.678Z',
      level: 'info',
      event: 'sale.registered',
      data: { saleId: 's-1', total: 25000 },
    });
  });

  it('añade requestId y userId del contexto de la petición', async () => {
    const { logger, parsed } = setup();

    await runWithRequestContext(
      { requestId: 'req-1', userId: 'user-1' },
      async () => {
        await Promise.resolve();
        logger.warn('x.y');
      },
    );

    expect(parsed()[0]).toMatchObject({
      requestId: 'req-1',
      userId: 'user-1',
      level: 'warn',
    });
  });

  it('añade clientRequestId (el x-request-id del cliente) si existe', () => {
    const { logger, parsed } = setup();
    runWithRequestContext(
      { requestId: 'req-1', clientRequestId: 'cli-9' },
      () => logger.info('x'),
    );
    expect(parsed()[0]).toMatchObject({
      requestId: 'req-1',
      clientRequestId: 'cli-9',
    });
  });

  it('fuera de una petición no incluye requestId ni userId', () => {
    const { logger, parsed } = setup();
    logger.info('job.ran');
    expect(parsed()[0]).not.toHaveProperty('requestId');
    expect(parsed()[0]).not.toHaveProperty('userId');
  });

  describe('umbral de nivel', () => {
    it('descarta lo que está por debajo del umbral', () => {
      const { logger, parsed } = setup('warn');

      logger.debug('d');
      logger.info('i');
      logger.warn('w');
      logger.error('e');

      expect(parsed().map((l) => l.event)).toEqual(['w', 'e']);
    });

    it.each([
      ['debug', 'debug'],
      ['INFO', 'info'],
      [' warn ', 'warn'],
      ['error', 'error'],
      ['verbose', 'info'],
      ['', 'info'],
      [undefined, 'info'],
    ])('parseLogLevel(%p) → %s', (raw, expected) => {
      expect(parseLogLevel(raw)).toBe(expected);
    });

    it('por defecto (sin nivel) es info', () => {
      const lines: string[] = [];
      const logger = new JsonAppLogger({ write: (line) => lines.push(line) });
      logger.debug('d');
      logger.info('i');
      expect(lines).toHaveLength(1);
    });
  });

  describe('errores', () => {
    it('cadena real de producción: ApplicationError → RepositoryError (mapPrismaError) → error de conexión; la causa raíz llega al log', () => {
      const { logger, lines, parsed } = setup();
      // Lo que entrega el driver cuando la BD está caída.
      const driverError = Object.assign(
        new Error('connect ECONNREFUSED 10.0.0.5:5432'),
        { code: 'ECONNREFUSED' },
      );
      const repoError = mapPrismaError(driverError, 'No se pudo leer', {
        entity: 'Sale',
        operation: 'read',
      });
      const appError = fromRepositoryError(repoError);

      logger.error('http.server_error', { statusCode: 503 }, appError);

      expect(lines[0].level).toBe('error');
      const { error } = parsed()[0];
      expect(error).toMatchObject({
        name: 'ApplicationError',
        code: 'UNAVAILABLE',
        kind: 'INFRASTRUCTURE',
        cause: {
          name: 'RepositoryError',
          message: 'No se pudo conectar con la base de datos',
          code: 'UNAVAILABLE',
          meta: { entity: 'Sale', operation: 'read' },
          cause: {
            name: 'Error',
            message: 'connect ECONNREFUSED 10.0.0.5:5432',
            code: 'ECONNREFUSED',
          },
        },
      });
      // Stack completo solo en el error de arriba.
      expect(error.stack).toContain('ApplicationError');
      expect(error.stack.length).toBeGreaterThan(200);
      for (const cause of [error.cause, error.cause.cause]) {
        expect((cause.stack ?? '').length).toBeLessThanOrEqual(600);
      }
    });

    it('incluye errorCode (Prisma) de las causas', () => {
      const { logger, parsed } = setup();
      const prismaLike = Object.assign(
        new Error("Can't reach database server"),
        { name: 'PrismaClientInitializationError', errorCode: 'P1001' },
      );
      logger.error('x', undefined, new Error('arriba', { cause: prismaLike }));
      expect(parsed()[0].error.cause).toMatchObject({
        name: 'PrismaClientInitializationError',
        errorCode: 'P1001',
      });
    });

    it('recorre como máximo 4 niveles de causa y tolera ciclos', () => {
      const { logger, parsed } = setup();
      let chain: Error = new Error('nivel-6');
      for (let i = 5; i >= 0; i--) {
        chain = new Error(`nivel-${i}`, { cause: chain });
      }
      const a = new Error('a');
      const b = new Error('b', { cause: a });
      (a as { cause?: unknown }).cause = b;

      logger.error('deep', undefined, chain);
      logger.error('cycle', undefined, a);

      const [deep, cycle] = parsed();
      const levels: string[] = [];
      let node = deep.error;
      while (node && typeof node === 'object') {
        if (node.message) levels.push(node.message);
        node = node.cause;
      }
      expect(levels).toEqual([
        'nivel-0',
        'nivel-1',
        'nivel-2',
        'nivel-3',
        'nivel-4',
      ]);
      expect(cycle.error.message).toBe('a');
      expect(cycle.error.cause.message).toBe('b');
      expect(JSON.stringify(cycle.error)).toContain('[Circular]');
    });

    it('meta de las causas pasa por la misma redacción', () => {
      const { logger, lines } = setup();
      const repo = new RepositoryError('falló', 'UNKNOWN', {
        meta: { entity: 'User', field: 'x' },
      });
      (repo.meta as Record<string, unknown>).password = 'hunter2';
      logger.error('x', undefined, new Error('top', { cause: repo }));
      expect(lines[0].line).not.toContain('hunter2');
      expect(lines[0].line).toContain('"entity":"User"');
    });

    it('acepta valores lanzados que no son Error', () => {
      const { logger, parsed } = setup();
      logger.error('x', undefined, 'texto lanzado');
      expect(parsed()[0].error).toEqual({
        name: 'NonError',
        message: 'texto lanzado',
      });
    });

    it('un Error dentro de data también se serializa', () => {
      const { logger, parsed } = setup();
      logger.warn('x', { reason: new Error('motivo') });
      expect(parsed()[0].data.reason).toMatchObject({
        name: 'Error',
        message: 'motivo',
      });
    });
  });

  describe('redacción de secretos', () => {
    it('redacta recursivamente claves sensibles sin distinguir mayúsculas', () => {
      const { logger, lines, parsed } = setup();

      logger.info('user.login', {
        userId: 'u-1',
        password: 'hunter2',
        PasswordHash: '$2b$10$abc',
        accessToken: 'eyJhbGciOi',
        nested: {
          Authorization: 'Bearer eyJ',
          refresh_token: 'r',
          clientSecret: 's',
          cookie: 'sid=1',
          list: [{ token: 't' }, { ok: 1 }],
        },
      });

      expect(parsed()[0].data).toEqual({
        userId: 'u-1',
        password: '[REDACTED]',
        PasswordHash: '[REDACTED]',
        accessToken: '[REDACTED]',
        nested: {
          Authorization: '[REDACTED]',
          refresh_token: '[REDACTED]',
          clientSecret: '[REDACTED]',
          cookie: '[REDACTED]',
          list: [{ token: '[REDACTED]' }, { ok: 1 }],
        },
      });
      for (const secret of ['hunter2', '$2b$10$abc', 'eyJ', 'sid=1']) {
        expect(lines[0].line).not.toContain(secret);
      }
    });

    it('redacta también un objeto completo bajo una clave sensible', () => {
      const { logger, parsed } = setup();
      logger.info('x', { headers: { authorization: { scheme: 'Bearer' } } });
      expect(parsed()[0].data.headers.authorization).toBe('[REDACTED]');
    });

    it.each([
      'pwd',
      'pass',
      'userPass',
      'pass_word',
      'jwt',
      'idJwt',
      'apiKey',
      'api_key',
      'API-KEY',
      'refresh',
      'refreshValue',
      'bearer',
      'credential',
      'credentials',
      'otp',
      'otpCode',
      'privateKey',
      'private_key',
      'connectionString',
      'connection_string',
      'secret',
      'cookie',
      'authorization',
      'email',
      'customerEmail',
      'phone',
      'phoneNumber',
      'tokenVersion',
    ])('redacta la clave sensible %s', (key) => {
      const { logger, lines, parsed } = setup();
      logger.info('x', { [key]: 'VALOR-SENSIBLE' });
      expect(parsed()[0].data[key]).toBe('[REDACTED]');
      expect(lines[0].line).not.toContain('VALOR-SENSIBLE');
    });

    it.each([
      'passengerCount',
      'bypassReason',
      'compass',
      'hotpath',
      'footprint',
      'sessionVersion',
      'cashPaymentsTotal',
      'loginFingerprint',
      'replacedActiveSession',
    ])('no redacta la clave inocua %s', (key) => {
      const { logger, parsed } = setup();
      logger.info('x', { [key]: 'visible' });
      expect(parsed()[0].data[key]).toBe('visible');
    });

    const JWT =
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1LTEifQ.c2lnbmF0dXJl_-x';
    const BCRYPT =
      '$2b$10$' + 'N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy';
    const DSN_PASSWORD = 'SuperS3cr3t';

    it.each([
      ['Bearer', 'Authorization: Bearer abc.DEF-123_xyz', 'abc.DEF-123_xyz'],
      ['JWT', `token inválido ${JWT} rechazado`, JWT],
      ['bcrypt', `hash ${BCRYPT} no coincide`, BCRYPT.slice(7)],
      [
        'credenciales de postgres',
        `no se pudo conectar a postgresql://fitium:${DSN_PASSWORD}@db:5432/fitium`,
        DSN_PASSWORD,
      ],
      [
        'credenciales de postgres (esquema corto)',
        `postgres://admin:${DSN_PASSWORD}@10.0.0.5/db`,
        DSN_PASSWORD,
      ],
    ])(
      'borra secretos (%s) de los mensajes y stacks de errores y causas',
      (_label, message, secret) => {
        const { logger, lines, parsed } = setup();
        const cause = new Error(message);
        logger.error('x', undefined, new Error(message, { cause }));

        expect(lines[0].line).not.toContain(secret);
        expect(lines[0].line).toContain('[REDACTED]');
        expect(parsed()[0].error.message).toContain('[REDACTED]');
        expect(parsed()[0].error.cause.message).toContain('[REDACTED]');
      },
    );

    it('borra la contraseña de una URL de conexión pero deja el host', () => {
      const { logger, parsed } = setup();
      logger.error(
        'x',
        undefined,
        new Error(
          `fallo en postgresql://fitium:${DSN_PASSWORD}@db:5432/fitium`,
        ),
      );
      expect(parsed()[0].error.message).toContain('@db:5432/fitium');
      expect(parsed()[0].error.message).not.toContain('fitium:');
    });
  });

  describe('robustez', () => {
    it('referencias circulares → [Circular], sin lanzar', () => {
      const { logger, parsed } = setup();
      const a: Record<string, unknown> = { id: 'a' };
      a.self = a;
      const shared = { k: 1 };

      logger.info('x', { a, left: shared, right: shared });

      const { data } = parsed()[0];
      expect(data.a.self).toBe('[Circular]');
      // Una referencia compartida (no circular) se serializa normal.
      expect(data.left).toEqual({ k: 1 });
      expect(data.right).toEqual({ k: 1 });
    });

    it('limita la profundidad', () => {
      const { logger, parsed } = setup();
      let deep: Record<string, unknown> = { leaf: true };
      for (let i = 0; i < 20; i++) deep = { child: deep };

      logger.info('x', { deep });

      expect(JSON.stringify(parsed()[0].data)).toContain('[MaxDepth]');
    });

    it('trunca strings y arrays enormes y acota el tamaño de la línea', () => {
      const { logger, lines, parsed } = setup();

      logger.info('x', {
        big: 'a'.repeat(100_000),
        many: Array.from({ length: 10_000 }, (_, i) => i),
      });

      expect(lines[0].line.length).toBeLessThanOrEqual(16 * 1024);
      const { data } = parsed()[0];
      expect(data.big.length).toBeLessThan(3000);
      expect(data.big).toContain('[truncated');
      expect(data.many.length).toBeLessThanOrEqual(51);
    });

    it('si aun así la línea excede el máximo, sustituye data por un aviso', () => {
      const { logger, lines, parsed } = setup();
      const wide: Record<string, string> = {};
      for (let i = 0; i < 40; i++) wide[`k${i}`] = 'v'.repeat(1900);
      const deepWide = { a: wide, b: wide, c: wide };

      logger.info('x', deepWide);

      expect(lines[0].line.length).toBeLessThanOrEqual(16 * 1024);
      expect(parsed()[0].data).toMatchObject({ truncated: true });
      expect(parsed()[0].event).toBe('x');
    });

    it('el máximo de línea se mide en bytes UTF-8 y queda por debajo de 16 KiB', () => {
      expect(MAX_LINE_BYTES).toBeLessThan(16 * 1024);
      const { logger, lines, parsed } = setup();
      const data: Record<string, string> = {};
      // ~15K caracteres pero ~45K bytes (€ ocupa 3 bytes).
      for (let i = 0; i < 8; i++) data[`k${i}`] = '€'.repeat(1900);

      logger.info('x', data);

      expect(Buffer.byteLength(lines[0].line, 'utf8')).toBeLessThanOrEqual(
        MAX_LINE_BYTES,
      );
      expect(parsed()[0].data).toMatchObject({ truncated: true });
    });

    describe('error demasiado grande: se degrada por pasos, no se pierde todo', () => {
      // Típico de PrismaClientValidationError: volcado de argumentos con
      // comillas y saltos de línea (cada uno ocupa 2 caracteres al escapar).
      const prismaDump = (marker: string) =>
        'Invalid `prisma.sale.update()` invocation:\n\n{\n' +
        `  "data": { "nota": "${marker} ñandú €" },\n`.repeat(180) +
        '}';

      function bigError(): Error {
        const validation = Object.assign(new Error(prismaDump('raíz')), {
          name: 'PrismaClientValidationError',
        });
        const repo = new RepositoryError(prismaDump('repo'), 'VALIDATION', {
          cause: validation,
        });
        return ApplicationError.internal(
          'No se pudo registrar la venta',
          'SALE_CREATE_FAILED',
          repo,
        );
      }

      it('~6KB por nivel: la línea cabe y conserva name, message y code del error', () => {
        const { logger, lines, parsed } = setup();
        expect(prismaDump('x').length).toBeGreaterThan(6000);

        logger.error(
          'http.server_error',
          { method: 'POST', path: '/sales', statusCode: 500 },
          bigError(),
        );

        expect(Buffer.byteLength(lines[0].line, 'utf8')).toBeLessThanOrEqual(
          MAX_LINE_BYTES,
        );
        const entry = parsed()[0];
        expect(entry.event).toBe('http.server_error');
        expect(entry).not.toHaveProperty('truncated');
        expect(entry.error).toMatchObject({
          name: 'ApplicationError',
          message: 'No se pudo registrar la venta',
          code: 'SALE_CREATE_FAILED',
        });
        // Se conserva al menos el primer nivel de causa (resumido).
        expect(entry.error.cause).toMatchObject({
          name: 'RepositoryError',
          code: 'VALIDATION',
        });
      });

      it('mensaje enorme con comillas y saltos en el error y su causa (antes: solo cabecera)', () => {
        const { logger, lines, parsed } = setup();
        const message = '"k": "v",\n'.repeat(700);
        const error = Object.assign(
          new Error(message, { cause: new Error(message) }),
          { code: 'P2009' },
        );

        logger.error('x', { statusCode: 500 }, error);

        expect(Buffer.byteLength(lines[0].line, 'utf8')).toBeLessThanOrEqual(
          MAX_LINE_BYTES,
        );
        const entry = parsed()[0];
        expect(entry).not.toHaveProperty('truncated');
        expect(entry.error).toMatchObject({ name: 'Error', code: 'P2009' });
        expect(entry.error.message.length).toBeGreaterThan(0);
      });

      it('orden: data → stacks de las causas → stack principal recortado, conservando la cadena', () => {
        const { logger, lines, parsed } = setup();
        const message = '"k": "v",\n'.repeat(700);
        let error = new Error(message);
        for (let i = 0; i < 3; i++)
          error = new Error(message, { cause: error });

        logger.error('x', { statusCode: 500 }, error);

        expect(Buffer.byteLength(lines[0].line, 'utf8')).toBeLessThanOrEqual(
          MAX_LINE_BYTES,
        );
        const entry = parsed()[0];
        expect(entry.data).toMatchObject({ truncated: true });
        expect(entry.error.cause).not.toHaveProperty('stack');
        expect(entry.error.cause.cause).not.toHaveProperty('stack');
        expect(entry.error.stack.length).toBeLessThanOrEqual(1100);
        expect(entry.error.cause.cause.cause.message.length).toBeGreaterThan(0);
      });

      it('último paso antes de solo cabecera: error queda en {name, message, code}', () => {
        const { logger, lines, parsed } = setup();
        const message = '\u0001'.repeat(1990);
        let error: Error = Object.assign(new Error(message), { code: 'E1' });
        for (let i = 0; i < 4; i++) {
          error = Object.assign(new Error(message, { cause: error }), {
            code: 'E1',
          });
        }

        logger.error('x', undefined, error);

        expect(Buffer.byteLength(lines[0].line, 'utf8')).toBeLessThanOrEqual(
          MAX_LINE_BYTES,
        );
        const entry = parsed()[0];
        expect(entry).not.toHaveProperty('truncated');
        expect(Object.keys(entry.error).sort()).toEqual([
          'code',
          'message',
          'name',
        ]);
      });
    });

    it('fechas como ISO y bigint como string', () => {
      const { logger, parsed } = setup();
      logger.info('x', { at: NOW, big: BigInt(10) });
      expect(parsed()[0].data).toEqual({ at: NOW.toISOString(), big: '10' });
    });

    it('nunca lanza aunque falle la escritura', () => {
      const logger = new JsonAppLogger({
        write: () => {
          throw new Error('stdout cerrado');
        },
      });
      expect(() => logger.error('x', { a: 1 }, new Error('e'))).not.toThrow();
    });

    it('nunca lanza aunque un getter de data lance; aun así escribe la entrada', () => {
      const { logger, parsed } = setup();
      const evil = {};
      Object.defineProperty(evil, 'boom', {
        enumerable: true,
        get() {
          throw new Error('getter');
        },
      });

      expect(() => logger.info('x', { evil })).not.toThrow();
      expect(parsed()[0].event).toBe('x');
    });
  });

  it('por defecto: error a stderr y el resto a stdout', () => {
    const out = jest.spyOn(process.stdout, 'write').mockReturnValue(true);
    const err = jest.spyOn(process.stderr, 'write').mockReturnValue(true);
    try {
      const logger = new JsonAppLogger({ level: 'debug' });
      logger.info('i');
      logger.error('e');

      expect(out).toHaveBeenCalledTimes(1);
      expect(String(out.mock.calls[0][0])).toMatch(/"event":"i".*\n$/);
      expect(err).toHaveBeenCalledTimes(1);
      expect(String(err.mock.calls[0][0])).toMatch(/"event":"e".*\n$/);
    } finally {
      out.mockRestore();
      err.mockRestore();
    }
  });
});
