import {
  createRequestContext,
  getRequestContext,
  runWithRequestContext,
  setRequestUserId,
} from './request-context';

const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

describe('request-context', () => {
  it('fuera de una petición no hay contexto', () => {
    expect(getRequestContext()).toBeUndefined();
  });

  it('el contexto sobrevive a toda la cadena asíncrona de la petición', async () => {
    const seen: (string | undefined)[] = [];

    await runWithRequestContext({ requestId: 'req-1' }, async () => {
      seen.push(getRequestContext()?.requestId);
      await tick();
      seen.push(getRequestContext()?.requestId);
      await sleep(5);
      seen.push(getRequestContext()?.requestId);
      await Promise.all([
        (async () => {
          await tick();
          seen.push(getRequestContext()?.requestId);
        })(),
      ]);
      await new Promise<void>((resolve) =>
        process.nextTick(() => {
          seen.push(getRequestContext()?.requestId);
          resolve();
        }),
      );
    });

    expect(seen).toEqual(['req-1', 'req-1', 'req-1', 'req-1', 'req-1']);
    expect(getRequestContext()).toBeUndefined();
  });

  it('peticiones concurrentes no se mezclan', async () => {
    const run = (id: string, delay: number) =>
      runWithRequestContext({ requestId: id }, async () => {
        await sleep(delay);
        return getRequestContext()?.requestId;
      });

    await expect(Promise.all([run('a', 15), run('b', 1)])).resolves.toEqual([
      'a',
      'b',
    ]);
  });

  it('setRequestUserId fija el usuario del contexto en curso y es visible después de await', async () => {
    const store = { requestId: 'req-2' } as {
      requestId: string;
      userId?: string;
    };

    await runWithRequestContext(store, async () => {
      await tick();
      setRequestUserId('user-9');
      await tick();
      expect(getRequestContext()?.userId).toBe('user-9');
    });

    // Es el mismo objeto: quien lo capturó (p. ej. el log de acceso) lo ve.
    expect(store.userId).toBe('user-9');
  });

  it('setRequestUserId fuera de una petición no hace nada ni lanza', () => {
    expect(() => setRequestUserId('u')).not.toThrow();
    expect(getRequestContext()).toBeUndefined();
  });

  describe('createRequestContext', () => {
    it('siempre genera un requestId propio (UUID v4), aunque el cliente envíe uno', () => {
      const store = createRequestContext('proxy-abc.123');
      expect(store.requestId).toMatch(UUID_V4);
      expect(store.requestId).not.toBe('proxy-abc.123');
    });

    it.each([
      'abc',
      'A-b_c.9',
      '0f8fad5b-d9cb-469f-a165-70867728950e',
      'x'.repeat(64),
    ])(
      'conserva un id del cliente seguro como clientRequestId: %s',
      (incoming) => {
        expect(createRequestContext(incoming).clientRequestId).toBe(incoming);
      },
    );

    it.each([
      ['vacío', ''],
      ['demasiado largo', 'x'.repeat(65)],
      ['con espacios', 'a b'],
      ['salto de línea (inyección en logs)', 'abc\n{"level":"error"}'],
      ['caracteres raros', '<script>'],
      ['ausente', undefined],
      ['repetido (array)', ['a', 'b']],
    ])(
      'descarta el id del cliente si no es válido (%s)',
      (_label, incoming) => {
        const store = createRequestContext(
          incoming as string | string[] | undefined,
        );
        expect(store.requestId).toMatch(UUID_V4);
        expect(store).not.toHaveProperty('clientRequestId');
      },
    );

    it('genera ids distintos cada vez', () => {
      expect(createRequestContext(undefined).requestId).not.toBe(
        createRequestContext(undefined).requestId,
      );
    });
  });
});
