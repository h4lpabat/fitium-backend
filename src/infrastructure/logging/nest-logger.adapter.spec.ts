import { FakeAppLogger } from 'src/application/shared/testing/fake-app-logger';
import { NestLoggerAdapter } from './nest-logger.adapter';

function setup() {
  const appLogger = new FakeAppLogger();
  return { appLogger, adapter: new NestLoggerAdapter(appLogger) };
}

describe('NestLoggerAdapter (logs propios de Nest → AppLogger)', () => {
  it.each([
    ['log', 'info'],
    ['verbose', 'debug'],
    ['debug', 'debug'],
    ['warn', 'warn'],
  ] as const)('%s → %s con evento nest.log y contexto', (method, level) => {
    const { appLogger, adapter } = setup();

    adapter[method]('Mapped {/customers, GET} route', 'RouterExplorer');

    expect(appLogger.entries).toEqual([
      {
        level,
        event: 'nest.log',
        data: {
          context: 'RouterExplorer',
          message: 'Mapped {/customers, GET} route',
        },
        error: undefined,
      },
    ]);
  });

  it('sin contexto solo incluye el mensaje', () => {
    const { appLogger, adapter } = setup();
    adapter.log('hola');
    expect(appLogger.entries[0].data).toEqual({ message: 'hola' });
  });

  it('error(message, stack, context) → error con stack y contexto', () => {
    const { appLogger, adapter } = setup();
    const stack = 'Error: x\n    at foo (file.ts:1:1)';

    adapter.error('falló algo', stack, 'ExceptionHandler');

    expect(appLogger.entries[0]).toMatchObject({
      level: 'error',
      event: 'nest.log',
      data: { context: 'ExceptionHandler', message: 'falló algo', stack },
    });
  });

  it('error(message, context) sin stack', () => {
    const { appLogger, adapter } = setup();
    adapter.error('falló', 'NestApplication');
    expect(appLogger.entries[0].data).toEqual({
      context: 'NestApplication',
      message: 'falló',
    });
  });

  it('error(Error) pasa el error como error', () => {
    const { appLogger, adapter } = setup();
    const boom = new Error('boom');

    adapter.error(boom, undefined, 'ExceptionHandler');

    expect(appLogger.entries[0]).toMatchObject({
      level: 'error',
      data: { context: 'ExceptionHandler', message: 'boom' },
      error: boom,
    });
  });

  it('fatal → error', () => {
    const { appLogger, adapter } = setup();
    adapter.fatal('caída', 'Bootstrap');
    expect(appLogger.entries[0].level).toBe('error');
  });

  it('mensajes no-string se pasan como datos', () => {
    const { appLogger, adapter } = setup();
    adapter.log({ a: 1 }, 'Ctx');
    expect(appLogger.entries[0].data).toEqual({
      context: 'Ctx',
      message: { a: 1 },
    });
  });
});
