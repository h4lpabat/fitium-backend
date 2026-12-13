import { Result } from 'src/shared/result';

export interface SeedDatabaseTarget {
  host: string;
  port: string;
  database: string;
  isRemote: boolean;
  /** Human-readable target, safe to print: never contains credentials. */
  description: string;
}

export type SeedDatabaseTargetErrorCode =
  | 'DATABASE_URL_MISSING'
  | 'DATABASE_URL_INVALID'
  | 'REMOTE_DATABASE_NOT_ALLOWED';

export interface SeedDatabaseTargetError {
  code: SeedDatabaseTargetErrorCode;
  message: string;
}

export const ALLOW_REMOTE_DATABASE_VARIABLE = 'SEED_ALLOW_REMOTE_DATABASE';

const POSTGRES_PROTOCOLS = new Set(['postgres:', 'postgresql:']);
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);
const DEFAULT_HOST = 'localhost';
const DEFAULT_PORT = '5432';

/**
 * Works out which database the seed would wipe and refuses anything that is
 * not on this machine unless SEED_ALLOW_REMOTE_DATABASE is exactly "true".
 * Messages never echo the URL, so the password is never printed.
 */
export function resolveSeedDatabaseTarget(
  databaseUrl: string | undefined,
  allowRemoteDatabase: string | undefined,
  /** `PGHOST`: the driver falls back to it when the URL has no host. */
  environmentHost?: string,
): Result<SeedDatabaseTarget, SeedDatabaseTargetError> {
  const trimmedUrl = (databaseUrl ?? '').trim();
  if (trimmedUrl.length === 0) {
    return Result.fail({
      code: 'DATABASE_URL_MISSING',
      message:
        'Falta DATABASE_URL en el archivo .env (la dirección de la base de datos).',
    });
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(trimmedUrl);
  } catch {
    return invalidUrl('no tiene un formato válido');
  }
  if (!POSTGRES_PROTOCOLS.has(parsedUrl.protocol)) {
    return invalidUrl('no es una base de datos PostgreSQL');
  }

  const database = safeDecode(parsedUrl.pathname.replace(/^\//, ''));
  if (database.length === 0) {
    return invalidUrl('no indica el nombre de la base de datos');
  }

  // libpq and node-postgres let ?host= override the host of the URL. When it
  // is repeated, guard and driver could disagree on which one wins: refuse.
  const hostParameters = parsedUrl.searchParams.getAll('host');
  if (hostParameters.length > 1) {
    return invalidUrl('repite el parámetro host');
  }
  const host =
    hostParameters[0] ||
    stripIpv6Brackets(parsedUrl.hostname) ||
    environmentHost?.trim() ||
    DEFAULT_HOST;
  const port = parsedUrl.port || DEFAULT_PORT;
  const isUnixSocket = host.startsWith('/');
  const isRemote = !isUnixSocket && !LOCAL_HOSTS.has(host.toLowerCase());

  if (isRemote && allowRemoteDatabase !== 'true') {
    return Result.fail({
      code: 'REMOTE_DATABASE_NOT_ALLOWED',
      message:
        `La base de datos está en otro equipo (${host}), no en este computador, así que no se tocó nada.\n` +
        `  Este script borra información y solo se usa con una base de datos local.\n` +
        `  Si de verdad quieres usarlo con ${host}, define ${ALLOW_REMOTE_DATABASE_VARIABLE}=true.`,
    });
  }

  const location = isUnixSocket ? host : `${host}:${port}`;
  return Result.ok({
    host,
    port,
    database,
    isRemote,
    description: `la base de datos "${database}" en ${location}`,
  });
}

function invalidUrl(
  reason: string,
): Result<SeedDatabaseTarget, SeedDatabaseTargetError> {
  return Result.fail({
    code: 'DATABASE_URL_INVALID',
    message: `DATABASE_URL en el archivo .env ${reason}.`,
  });
}

function stripIpv6Brackets(hostname: string): string {
  return hostname.replace(/^\[(.*)\]$/, '$1');
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
