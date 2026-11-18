import { ApplicationError } from 'src/application/errors/application.error';
import { AppLogger, LogLevel } from 'src/application/shared/app-logger';
import { RepositoryError } from 'src/domain/errors/repository.error';
import { JsonAppLogger, parseLogLevel } from './json-app-logger';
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
    it('serializa name, message, code, stack y la causa (un nivel)', () => {
      const { logger, lines, parsed } = setup();
      const repoError = RepositoryError.unavailable('ECONNREFUSED');
      const appError = ApplicationError.infrastructure(
        'BD no disponible',
        'DEPENDENCY_UNAVAILABLE',
        repoError,
      );

      logger.error('http.unhandled_error', { statusCode: 503 }, appError);

      expect(lines[0].level).toBe('error');
      const { error } = parsed()[0];
      expect(error).toMatchObject({
        name: 'ApplicationError',
        message: 'BD no disponible',
        code: 'DEPENDENCY_UNAVAILABLE',
        cause: {
          name: 'RepositoryError',
          message: 'ECONNREFUSED',
          code: 'UNAVAILABLE',
        },
      });
      expect(error.stack).toContain('BD no disponible');
      expect(error.cause.stack).toContain('ECONNREFUSED');
      // Solo un nivel de causa.
      expect(error.cause).not.toHaveProperty('cause');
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
