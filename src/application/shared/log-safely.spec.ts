import { logSafely } from './log-safely';
import { FakeAppLogger } from './testing/fake-app-logger';

describe('logSafely', () => {
  it('registra el evento con el nivel y los datos que construye la función', () => {
    const logger = new FakeAppLogger();

    logSafely(logger, 'warn', 'x.done', () => ({ id: 'a', count: 2 }));

    expect(logger.entries).toEqual([
      {
        level: 'warn',
        event: 'x.done',
        data: { id: 'a', count: 2 },
        error: undefined,
      },
    ]);
  });

  it('sin función de datos registra el evento sin data', () => {
    const logger = new FakeAppLogger();
    logSafely(logger, 'info', 'x.done');
    expect(logger.find('x.done')).toMatchObject({
      level: 'info',
      data: undefined,
    });
  });

  it('si construir los datos lanza, no lanza y registra igualmente el evento con dataError', () => {
    const logger = new FakeAppLogger();

    expect(() =>
      logSafely(logger, 'info', 'sale.registered', () => {
        throw new TypeError(
          "Cannot read properties of undefined (reading 'map')",
        );
      }),
    ).not.toThrow();

    expect(logger.find('sale.registered')).toMatchObject({
      level: 'info',
      data: { dataError: 'TypeError' },
    });
  });

  it('si el logger lanza, no lanza', () => {
    const logger = new FakeAppLogger();
    logger.breakWith(new Error('logger roto'));

    expect(() =>
      logSafely(logger, 'info', 'x', () => ({ a: 1 })),
    ).not.toThrow();
  });
});
