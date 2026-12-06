import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';

/**
 * Contexto de la petición HTTP en curso. Es mutable a propósito: `userId` se
 * conoce después del guard JWT y se fija sobre el mismo objeto, así quien lo
 * haya capturado antes (el log de acceso) también lo ve.
 */
export interface RequestContextStore {
  /** Id propio, siempre generado por el servidor (autoritativo). */
  requestId: string;
  userId?: string;
  /**
   * `x-request-id` que envió el cliente o el proxy, si es seguro. Solo sirve
   * para correlacionar con sus trazas: cualquiera puede fijarlo, así que nunca
   * sustituye al `requestId`.
   */
  clientRequestId?: string;
}

const storage = new AsyncLocalStorage<RequestContextStore>();

/** Ejecuta `fn` (y toda su cadena asíncrona) dentro del contexto dado. */
export function runWithRequestContext<T>(
  store: RequestContextStore,
  fn: () => T,
): T {
  return storage.run(store, fn);
}

export function getRequestContext(): RequestContextStore | undefined {
  return storage.getStore();
}

/** Fija el usuario autenticado en el contexto en curso (no-op fuera de él). */
export function setRequestUserId(userId: string): void {
  const store = storage.getStore();
  if (store) {
    store.userId = userId;
  }
}

export const REQUEST_ID_HEADER = 'x-request-id';

const SAFE_REQUEST_ID = /^[A-Za-z0-9._-]{1,64}$/;

/**
 * Contexto nuevo para una petición: `requestId` siempre propio (UUID v4). El
 * `x-request-id` entrante se conserva aparte como `clientRequestId` solo si es
 * seguro (evita inyección en los logs y valores gigantes).
 */
export function createRequestContext(
  incoming: string | string[] | undefined,
): RequestContextStore {
  const store: RequestContextStore = { requestId: randomUUID() };
  if (typeof incoming === 'string' && SAFE_REQUEST_ID.test(incoming)) {
    store.clientRequestId = incoming;
  }
  return store;
}
