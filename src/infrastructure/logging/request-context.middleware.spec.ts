import { EventEmitter } from 'node:events';
import { Request, Response } from 'express';
import { FakeAppLogger } from 'src/application/shared/testing/fake-app-logger';
import { getRequestContext } from './request-context';
import { RequestContextMiddleware } from './request-context.middleware';

function fakeRes() {
  const res = new EventEmitter() as EventEmitter & {
    statusCode: number;
    writableFinished: boolean;
    headersSent: boolean;
    headers: Record<string, string>;
    setHeader: (name: string, value: string) => void;
  };
  res.statusCode = 200;
  res.writableFinished = false;
  res.headersSent = false;
  res.headers = {};
  res.setHeader = (name, value) => {
    res.headers[name.toLowerCase()] = value;
  };
  return res;
}

function setup() {
  const logger = new FakeAppLogger();
  const middleware = new RequestContextMiddleware(logger);
  const req = {
    method: 'POST',
    originalUrl: '/sales?x=1',
    url: '/sales?x=1',
    headers: {},
  } as unknown as Request;
  const res = fakeRes();
  return { logger, middleware, req, res };
}

describe('RequestContextMiddleware', () => {
  it('ejecuta next() dentro del contexto y fija la cabecera x-request-id', () => {
    const { middleware, req, res } = setup();
    let inside: string | undefined;

    middleware.use(req, res as unknown as Response, () => {
      inside = getRequestContext()?.requestId;
    });

    expect(inside).toBeDefined();
    expect(res.headers['x-request-id']).toBe(inside);
  });

  it('cliente que corta la conexión antes de terminar → http.request.aborted (warn), una vez', () => {
    const { middleware, req, res, logger } = setup();
    middleware.use(req, res as unknown as Response, () => undefined);

    res.emit('close');
    res.emit('close');

    expect(logger.events()).toEqual(['http.request.aborted']);
    expect(logger.entries[0]).toMatchObject({
      level: 'warn',
      data: { method: 'POST', path: '/sales' },
    });
  });

  it('abortada sin respuesta enviada: statusCode null y responseSent false (no un 200 falso)', () => {
    const { middleware, req, res, logger } = setup();
    middleware.use(req, res as unknown as Response, () => undefined);

    res.emit('close');

    expect(logger.entries[0].data).toEqual({
      method: 'POST',
      path: '/sales',
      statusCode: null,
      responseSent: false,
      durationMs: expect.any(Number),
    });
  });

  it('abortada con la cabecera ya enviada: statusCode real y responseSent true', () => {
    const { middleware, req, res, logger } = setup();
    middleware.use(req, res as unknown as Response, () => undefined);

    res.statusCode = 201;
    res.headersSent = true;
    res.emit('close');

    expect(logger.entries[0].data).toMatchObject({
      statusCode: 201,
      responseSent: true,
    });
  });

  it('x-request-id del cliente: se guarda como clientRequestId; la cabecera devuelve el id propio', () => {
    const { middleware, req, res } = setup();
    req.headers['x-request-id'] = 'cliente-123';
    let inside: { requestId: string; clientRequestId?: string } | undefined;

    middleware.use(req, res as unknown as Response, () => {
      inside = getRequestContext();
    });

    expect(inside?.clientRequestId).toBe('cliente-123');
    expect(inside?.requestId).not.toBe('cliente-123');
    expect(res.headers['x-request-id']).toBe(inside?.requestId);
  });

  it('segunda pasada sobre la misma petición (registro global + del módulo): mismo contexto y UNA línea de acceso', () => {
    const { middleware, req, res, logger } = setup();
    const seen: (string | undefined)[] = [];

    middleware.use(req, res as unknown as Response, () => {
      seen.push(getRequestContext()?.requestId);
    });
    // Fuera de contexto (como tras un body-parser asíncrono).
    middleware.use(req, res as unknown as Response, () => {
      seen.push(getRequestContext()?.requestId);
    });

    res.writableFinished = true;
    res.emit('finish');
    res.emit('close');

    expect(seen[0]).toBeDefined();
    expect(seen[1]).toBe(seen[0]);
    expect(res.headers['x-request-id']).toBe(seen[0]);
    expect(logger.events()).toEqual(['http.request.completed']);
  });

  it("'finish' y luego 'close' → una sola entrada completed", () => {
    const { middleware, req, res, logger } = setup();
    middleware.use(req, res as unknown as Response, () => undefined);

    res.statusCode = 201;
    res.writableFinished = true;
    res.emit('finish');
    res.emit('close');

    expect(logger.events()).toEqual(['http.request.completed']);
    expect(logger.entries[0]).toMatchObject({
      level: 'info',
      data: { method: 'POST', path: '/sales', statusCode: 201 },
    });
  });

  it('5xx → warn http.request.completed (el error ya lo registra el filtro)', () => {
    const { middleware, req, res, logger } = setup();
    middleware.use(req, res as unknown as Response, () => undefined);

    res.statusCode = 503;
    res.writableFinished = true;
    res.emit('finish');

    expect(logger.entries).toHaveLength(1);
    expect(logger.entries[0]).toMatchObject({
      level: 'warn',
      event: 'http.request.completed',
      data: { statusCode: 503 },
    });
  });

  it('si el logger lanza, la petición no se rompe', () => {
    const { req, res } = setup();
    const throwing = new FakeAppLogger();
    throwing.info = () => {
      throw new Error('logger roto');
    };
    const middleware = new RequestContextMiddleware(throwing);
    const next = jest.fn();

    middleware.use(req, res as unknown as Response, next);
    res.writableFinished = true;

    expect(() => res.emit('finish')).not.toThrow();
    expect(next).toHaveBeenCalledTimes(1);
  });
});
