import { AppLogger } from '../app-logger';
import { FakeAppLogger } from './fake-app-logger';

describe('FakeAppLogger', () => {
  it('es un AppLogger (sirve como sustituto en DI y en constructores)', () => {
    expect(new FakeAppLogger()).toBeInstanceOf(AppLogger);
  });

  it('breakWith: registra la entrada y después lanza', () => {
    const logger = new FakeAppLogger();
    logger.breakWith(new Error('roto'));

    expect(() => logger.info('x', { a: 1 })).toThrow('roto');
    expect(logger.events()).toEqual(['x']);
  });

  it('registra nivel, evento, datos y error en orden', () => {
    const logger = new FakeAppLogger();
    const boom = new Error('boom');

    logger.debug('a.debug', { n: 1 });
    logger.info('a.info');
    logger.warn('a.warn', { n: 2 });
    logger.error('a.error', { n: 3 }, boom);

    expect(logger.entries).toEqual([
      { level: 'debug', event: 'a.debug', data: { n: 1 }, error: undefined },
      { level: 'info', event: 'a.info', data: undefined, error: undefined },
      { level: 'warn', event: 'a.warn', data: { n: 2 }, error: undefined },
      { level: 'error', event: 'a.error', data: { n: 3 }, error: boom },
    ]);
  });

  it('busca por evento y por nivel', () => {
    const logger = new FakeAppLogger();
    logger.info('sale.registered', { saleId: 's1' });
    logger.info('sale.registered', { saleId: 's2' });
    logger.warn('sale.rejected');

    expect(logger.find('sale.registered')?.data).toEqual({ saleId: 's1' });
    expect(logger.find('nope')).toBeUndefined();
    expect(logger.findAll('sale.registered')).toHaveLength(2);
    expect(logger.has('sale.rejected')).toBe(true);
    expect(logger.has('nope')).toBe(false);
    expect(logger.byLevel('warn').map((e) => e.event)).toEqual([
      'sale.rejected',
    ]);
    expect(logger.events()).toEqual([
      'sale.registered',
      'sale.registered',
      'sale.rejected',
    ]);
  });

  it('clear() vacía lo registrado', () => {
    const logger = new FakeAppLogger();
    logger.info('x');
    logger.clear();
    expect(logger.entries).toEqual([]);
  });
});
