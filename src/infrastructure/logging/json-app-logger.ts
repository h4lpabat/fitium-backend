import {
  AppLogger,
  LogData,
  LogLevel,
} from 'src/application/shared/app-logger';
import { getRequestContext } from './request-context';

const LEVEL_ORDER: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

/** `LOG_LEVEL` → nivel; vacío o desconocido → `info`. */
export function parseLogLevel(raw: string | undefined): LogLevel {
  const normalized = (raw ?? '').trim().toLowerCase();
  return normalized in LEVEL_ORDER ? (normalized as LogLevel) : 'info';
}

export interface JsonAppLoggerOptions {
  /** Umbral mínimo (por defecto `info`). */
  level?: LogLevel;
  /** Reloj inyectable (pruebas). */
  now?: () => Date;
  /** Destino de cada línea (sin `\n`). Por defecto: error → stderr, resto → stdout. */
  write?: (line: string, level: LogLevel) => void;
}

/** Claves cuyo valor nunca se escribe (también si es un objeto). */
const SENSITIVE_KEY = /password|token|secret|authorization|hash|cookie/i;
const REDACTED = '[REDACTED]';

const MAX_DEPTH = 8;
const MAX_KEYS = 50;
const MAX_ARRAY_ITEMS = 50;
const MAX_STRING = 2_000;
const MAX_STACK = 4_000;
const MAX_EVENT = 200;
/** Máximo de caracteres de una línea completa. */
export const MAX_LINE_LENGTH = 16 * 1024;
/** Pendiente (rojo): hoy se mide en caracteres con el mismo máximo. */
export const MAX_LINE_BYTES = MAX_LINE_LENGTH;

/**
 * Implementación de `AppLogger`: una línea JSON por entrada (formato apto para
 * agregadores tipo CloudWatch/Loki/Datadog):
 *
 *   {"timestamp":"…Z","level":"info","event":"sale.registered",
 *    "requestId":"…","userId":"…","data":{…},"error":{…}}
 *
 * - `requestId`/`userId` salen del contexto de la petición (AsyncLocalStorage).
 * - Redacta claves sensibles en cualquier nivel de `data`.
 * - Acota profundidad, claves, arrays, strings y tamaño total; tolera
 *   referencias circulares y getters que lanzan.
 * - Nunca lanza.
 */
export class JsonAppLogger extends AppLogger {
  private readonly threshold: number;
  private readonly now: () => Date;
  private readonly write: (line: string, level: LogLevel) => void;

  constructor(options: JsonAppLoggerOptions = {}) {
    super();
    this.threshold = LEVEL_ORDER[options.level ?? 'info'];
    this.now = options.now ?? (() => new Date());
    this.write = options.write ?? defaultWrite;
  }

  debug(event: string, data?: LogData, error?: unknown): void {
    this.emit('debug', event, data, error);
  }

  info(event: string, data?: LogData, error?: unknown): void {
    this.emit('info', event, data, error);
  }

  warn(event: string, data?: LogData, error?: unknown): void {
    this.emit('warn', event, data, error);
  }

  error(event: string, data?: LogData, error?: unknown): void {
    this.emit('error', event, data, error);
  }

  isLevelEnabled(level: LogLevel): boolean {
    return LEVEL_ORDER[level] >= this.threshold;
  }

  private emit(
    level: LogLevel,
    event: string,
    data: LogData | undefined,
    error: unknown,
  ): void {
    if (!this.isLevelEnabled(level)) {
      return;
    }

    let header: Record<string, unknown> | undefined;
    try {
      header = this.header(level, event);
      const entry: Record<string, unknown> = { ...header };
      if (data !== undefined) {
        entry.data = sanitize(data, 0, []);
      }
      if (error !== undefined) {
        entry.error = serializeError(error, true);
      }

      let line = JSON.stringify(entry);
      if (line.length > MAX_LINE_LENGTH && entry.data !== undefined) {
        entry.data = { truncated: true, originalLength: line.length };
        line = JSON.stringify(entry);
      }
      if (line.length > MAX_LINE_LENGTH) {
        line = JSON.stringify({ ...header, truncated: true });
      }

      this.write(line, level);
    } catch {
      // Último recurso: al menos que conste el evento. Si también falla
      // (p. ej. stdout cerrado), se descarta en silencio.
      try {
        this.write(
          JSON.stringify({
            ...(header ?? { level, event: truncate(String(event), MAX_EVENT) }),
            logFailure: true,
          }),
          level,
        );
      } catch {
        /* nunca lanzar */
      }
    }
  }

  private header(level: LogLevel, event: string): Record<string, unknown> {
    const header: Record<string, unknown> = {
      timestamp: this.now().toISOString(),
      level,
      event: truncate(String(event), MAX_EVENT),
    };
    const context = getRequestContext();
    if (context?.requestId) {
      header.requestId = context.requestId;
    }
    if (context?.userId) {
      header.userId = context.userId;
    }
    return header;
  }
}

function defaultWrite(line: string, level: LogLevel): void {
  const stream = level === 'error' ? process.stderr : process.stdout;
  stream.write(`${line}\n`);
}

function truncate(value: string, max: number): string {
  return value.length > max
    ? `${value.slice(0, max)}…[truncated ${value.length - max} chars]`
    : value;
}

function sanitize(value: unknown, depth: number, ancestors: object[]): unknown {
  switch (typeof value) {
    case 'undefined':
    case 'boolean':
      return value;
    case 'string':
      return truncate(value, MAX_STRING);
    case 'number':
      return Number.isFinite(value) ? value : String(value);
    case 'bigint':
    case 'symbol':
      return value.toString();
    case 'function':
      return '[Function]';
  }

  if (value === null) {
    return null;
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? 'Invalid Date' : value.toISOString();
  }
  if (value instanceof Error) {
    return serializeError(value, false);
  }

  const object = value as object;
  if (ancestors.includes(object)) {
    return '[Circular]';
  }
  if (depth >= MAX_DEPTH) {
    return '[MaxDepth]';
  }

  ancestors.push(object);
  try {
    if (Array.isArray(object)) {
      const items = object
        .slice(0, MAX_ARRAY_ITEMS)
        .map((item) => sanitize(item, depth + 1, ancestors));
      if (object.length > MAX_ARRAY_ITEMS) {
        items.push(`[+${object.length - MAX_ARRAY_ITEMS} more]`);
      }
      return items;
    }

    if (object instanceof Map) {
      return sanitize(Object.fromEntries(object), depth + 1, ancestors);
    }
    if (object instanceof Set) {
      return sanitize([...object], depth + 1, ancestors);
    }

    // Decimal (Prisma), Buffer y similares saben serializarse.
    const toJSON = (object as { toJSON?: unknown }).toJSON;
    if (typeof toJSON === 'function') {
      return sanitize(toJSON.call(object), depth + 1, ancestors);
    }

    const keys = Object.keys(object);
    const output: Record<string, unknown> = {};
    for (const key of keys.slice(0, MAX_KEYS)) {
      if (SENSITIVE_KEY.test(key)) {
        output[key] = REDACTED;
        continue;
      }
      try {
        output[key] = sanitize(
          (object as Record<string, unknown>)[key],
          depth + 1,
          ancestors,
        );
      } catch {
        output[key] = '[Unserializable]';
      }
    }
    if (keys.length > MAX_KEYS) {
      output._truncatedKeys = keys.length - MAX_KEYS;
    }
    return output;
  } finally {
    ancestors.pop();
  }
}

/** name/message/code/kind/stack y, si `withCause`, la causa (un nivel). */
function serializeError(
  error: unknown,
  withCause: boolean,
): Record<string, unknown> {
  if (!(error instanceof Error)) {
    return { name: 'NonError', message: describeNonError(error) };
  }

  const output: Record<string, unknown> = {
    name: error.name,
    message: truncate(String(error.message), MAX_STRING),
  };

  const { code, kind } = error as { code?: unknown; kind?: unknown };
  if (typeof code === 'string' || typeof code === 'number') {
    output.code = code;
  }
  if (typeof kind === 'string') {
    output.kind = kind;
  }
  if (typeof error.stack === 'string') {
    output.stack = truncate(error.stack, MAX_STACK);
  }

  const cause = (error as { cause?: unknown }).cause;
  if (withCause && cause !== undefined) {
    output.cause = serializeError(cause, false);
  }
  return output;
}

function describeNonError(value: unknown): string {
  if (typeof value === 'string') {
    return truncate(value, MAX_STRING);
  }
  try {
    return truncate(
      JSON.stringify(sanitize(value, 0, [])) ?? String(value),
      MAX_STRING,
    );
  } catch {
    return '[Unserializable]';
  }
}
