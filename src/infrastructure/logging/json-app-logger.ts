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

/**
 * Claves cuyo valor nunca se escribe (también si es un objeto). Dos reglas:
 * - Subcadena (sin distinguir mayúsculas) para términos inequívocos: cubre
 *   `accesstoken`, `PasswordHash`, `x-api-key`… aunque no haya separadores.
 *   `tokenVersion` se sigue redactando a propósito: contiene "token" y la
 *   regla es conservadora (el código de logging usa `sessionVersion`).
 * - Palabra completa (partiendo camelCase, `_`, `-`, `.`) para términos cortos
 *   que como subcadena darían falsos positivos: `pass` (no `passengerCount`,
 *   `bypassReason`, `compass`) y `otp` (no `hotpath`, `footprint`).
 * `email` y `phone` son una red de seguridad para datos personales.
 */
const SENSITIVE_KEY_SUBSTRING =
  /password|passwd|pwd|secret|token|jwt|bearer|credential|authorization|cookie|hash|api[-_]?key|private[-_]?key|connection[-_]?string|refresh|email|phone/i;
const SENSITIVE_KEY_WORDS: ReadonlySet<string> = new Set(['pass', 'otp']);
const REDACTED = '[REDACTED]';

function isSensitiveKey(key: string): boolean {
  if (SENSITIVE_KEY_SUBSTRING.test(key)) {
    return true;
  }
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .some((word) => SENSITIVE_KEY_WORDS.has(word));
}

/**
 * Secretos reconocibles dentro de texto libre (mensajes y stacks de errores,
 * strings de `data`): cabecera Bearer, JWT, hash bcrypt y credenciales en
 * URLs de conexión (`postgres://user:pass@host` → `postgres://[REDACTED]@host`).
 */
const SECRET_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi, `Bearer ${REDACTED}`],
  [/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g, REDACTED],
  [/\$2[abxy]?\$\d{2}\$[./A-Za-z0-9]{20,}/g, REDACTED],
  [/\b([a-z][a-z0-9+.-]*:\/\/)[^\s:/@]+:[^\s/]+@/gi, `$1${REDACTED}@`],
];

function scrubSecrets(text: string): string {
  let output = text;
  for (const [pattern, replacement] of SECRET_PATTERNS) {
    output = output.replace(pattern, replacement);
  }
  return output;
}

const MAX_DEPTH = 8;
const MAX_KEYS = 50;
const MAX_ARRAY_ITEMS = 50;
const MAX_STRING = 2_000;
const MAX_STACK = 4_000;
/** Stack de cada causa (el completo solo va en el error de arriba). */
const MAX_CAUSE_STACK = 500;
/** Niveles de `cause` que se recorren por debajo del error principal. */
const MAX_CAUSE_DEPTH = 4;
/** Stack del error principal cuando la línea no cabe. */
const DEGRADED_STACK = 1_000;
/** Mensaje del error en el último paso de degradación. */
const DEGRADED_MESSAGE = 500;
const MAX_EVENT = 200;
/**
 * Máximo de BYTES (UTF-8) de una línea completa. Docker (json-file) y otros
 * agentes parten las líneas de más de 16 KiB y el JSON queda roto: se deja
 * margen por debajo.
 */
export const MAX_LINE_BYTES = 15 * 1024;

/**
 * Implementación de `AppLogger`: una línea JSON por entrada (formato apto para
 * agregadores tipo CloudWatch/Loki/Datadog):
 *
 *   {"timestamp":"…Z","level":"info","event":"sale.registered",
 *    "requestId":"…","userId":"…","data":{…},"error":{…}}
 *
 * - `requestId`/`userId` salen del contexto de la petición (AsyncLocalStorage).
 * - Redacta claves sensibles en cualquier nivel de `data` y secretos
 *   reconocibles (Bearer, JWT, bcrypt, URLs con credenciales) en el texto.
 * - Errores: cadena de `cause` hasta 4 niveles (stack completo solo arriba).
 * - Acota profundidad, claves, arrays, strings y tamaño total (en bytes); si la
 *   línea no cabe, degrada por pasos antes de dejar solo la cabecera.
 * - Tolera referencias circulares y getters que lanzan.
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
        entry.error = serializeError(error, 0, new Set());
      }

      const line = fitLine(entry, header);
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
    if (context?.clientRequestId) {
      header.clientRequestId = context.clientRequestId;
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

/** Borra secretos reconocibles y acota la longitud. */
function cleanText(value: string, max: number): string {
  // Se limpia algo más de lo que se conserva: un secreto que cruza el corte
  // se reconoce entero antes de recortar.
  const scrubbed = scrubSecrets(
    value.length > max * 2 ? value.slice(0, max * 2) : value,
  );
  if (scrubbed.length <= max && value.length <= max * 2) {
    return scrubbed;
  }
  return `${scrubbed.slice(0, max)}…[truncated ${Math.max(value.length - max, 0)} chars]`;
}

const byteLength = (line: string) => Buffer.byteLength(line, 'utf8');

/**
 * Serializa la entrada respetando `MAX_LINE_BYTES`. Si no cabe, degrada por
 * pasos (cada uno solo si el anterior no bastó) y en último caso deja solo la
 * cabecera:
 * 1. `data` → `{ truncated, originalBytes }`;
 * 2. sin stacks en las causas;
 * 3. stack principal recortado;
 * 4. solo el primer nivel de causa;
 * 5. error reducido a `{ name, message, code }`.
 */
function fitLine(
  entry: Record<string, unknown>,
  header: Record<string, unknown>,
): string {
  let line = JSON.stringify(entry);
  const originalBytes = byteLength(line);
  if (originalBytes <= MAX_LINE_BYTES) {
    return line;
  }

  const error = entry.error as Record<string, unknown> | undefined;
  const steps: Array<() => void> = [
    () => {
      if (entry.data !== undefined) {
        entry.data = { truncated: true, originalBytes };
      }
    },
    () => {
      let cause = error?.cause;
      while (isPlainRecord(cause)) {
        delete cause.stack;
        cause = cause.cause;
      }
    },
    () => {
      if (error && typeof error.stack === 'string') {
        error.stack = truncate(error.stack, DEGRADED_STACK);
      }
    },
    () => {
      if (error && isPlainRecord(error.cause)) {
        delete error.cause.cause;
      }
    },
    () => {
      if (error) {
        const reduced: Record<string, unknown> = {
          name: error.name,
          message: truncate(String(error.message ?? ''), DEGRADED_MESSAGE),
        };
        if (error.code !== undefined) {
          reduced.code = error.code;
        }
        entry.error = reduced;
      }
    },
  ];

  for (const step of steps) {
    step();
    line = JSON.stringify(entry);
    if (byteLength(line) <= MAX_LINE_BYTES) {
      return line;
    }
  }
  return JSON.stringify({ ...header, truncated: true });
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitize(value: unknown, depth: number, ancestors: object[]): unknown {
  switch (typeof value) {
    case 'undefined':
    case 'boolean':
      return value;
    case 'string':
      return cleanText(value, MAX_STRING);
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
    return serializeError(value, 0, new Set());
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
      if (isSensitiveKey(key)) {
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

/**
 * name/message/code/errorCode/kind/meta/stack y la cadena de `cause` (hasta
 * `MAX_CAUSE_DEPTH` niveles, con protección contra ciclos). El stack completo
 * solo en el error de arriba (`level` 0); las causas llevan uno corto. `meta`
 * pasa por la misma redacción y límites que `data`.
 */
function serializeError(
  error: unknown,
  level: number,
  seen: Set<unknown>,
): Record<string, unknown> {
  if (!(error instanceof Error)) {
    return { name: 'NonError', message: describeNonError(error) };
  }
  seen.add(error);

  const output: Record<string, unknown> = {
    name: String(error.name),
    message: cleanText(String(error.message), MAX_STRING),
  };

  const { code, errorCode, kind, meta } = error as {
    code?: unknown;
    errorCode?: unknown;
    kind?: unknown;
    meta?: unknown;
  };
  if (typeof code === 'string' || typeof code === 'number') {
    output.code = code;
  }
  if (typeof errorCode === 'string') {
    output.errorCode = errorCode;
  }
  if (typeof kind === 'string') {
    output.kind = kind;
  }
  if (typeof meta === 'object' && meta !== null) {
    output.meta = sanitize(meta, 1, []);
  }
  if (typeof error.stack === 'string') {
    output.stack = cleanText(
      error.stack,
      level === 0 ? MAX_STACK : MAX_CAUSE_STACK,
    );
  }

  const cause = (error as { cause?: unknown }).cause;
  if (cause !== undefined) {
    if (seen.has(cause)) {
      output.cause = '[Circular]';
    } else if (level >= MAX_CAUSE_DEPTH) {
      output.cause = { truncated: true };
    } else {
      output.cause = serializeError(cause, level + 1, seen);
    }
  }
  return output;
}

function describeNonError(value: unknown): string {
  if (typeof value === 'string') {
    return cleanText(value, MAX_STRING);
  }
  try {
    return cleanText(
      JSON.stringify(sanitize(value, 0, [])) ?? String(value),
      MAX_STRING,
    );
  } catch {
    return '[Unserializable]';
  }
}
