import {
  RepositoryError,
  RepositoryErrorMeta,
  RepositoryErrorOptions,
} from 'src/domain/errors/repository.error';
import { Prisma } from 'src/generated/prisma/client';

/**
 * Traduce errores de Prisma, del driver de PostgreSQL (SQLSTATE), de red/OS y
 * errores desconocidos a la taxonomía del dominio.
 *
 * Es el único lugar que conoce los códigos Pxxxx, los SQLSTATE y los códigos
 * de red. Cualquier repositorio que use `mapPrismaError` obtiene el mismo
 * comportamiento.
 */
export function mapPrismaError(
  error: unknown,
  fallback: string,
  meta?: RepositoryErrorMeta,
): RepositoryError {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    return mapKnownPrismaError(error, fallback, meta);
  }

  if (error instanceof Prisma.PrismaClientInitializationError) {
    const options: RepositoryErrorOptions = { cause: error, meta };

    // P1002/P1008 son timeouts de conexión; el resto son fallos de arranque,
    // credenciales, TLS o configuración.
    if (error.errorCode === 'P1002' || error.errorCode === 'P1008') {
      return RepositoryError.timeout(
        'Tiempo de espera agotado al conectar con la base de datos',
        options,
      );
    }

    return RepositoryError.unavailable(
      'No se pudo conectar con la base de datos',
      options,
    );
  }

  if (error instanceof Prisma.PrismaClientRustPanicError) {
    return RepositoryError.unavailable(
      'El motor de base de datos falló inesperadamente',
      { cause: error, meta },
    );
  }

  if (error instanceof Prisma.PrismaClientUnknownRequestError) {
    return RepositoryError.unknown(fallback, { cause: error, meta });
  }

  if (error instanceof Prisma.PrismaClientValidationError) {
    return RepositoryError.validation('Datos inválidos para la base de datos', {
      cause: error,
      meta,
    });
  }

  if (isTransactionApiError(error)) {
    return RepositoryError.unavailable(
      'Conflicto o interrupción de transacción; reintente la operación',
      { cause: error, meta },
    );
  }

  const operational = mapOperationalError(error, meta);
  if (operational) return operational;

  return RepositoryError.unknown(fallback, { cause: error, meta });
}

// ============================================================================
// Prisma: códigos Pxxxx
// ============================================================================

function mapKnownPrismaError(
  error: Prisma.PrismaClientKnownRequestError,
  fallback: string,
  meta?: RepositoryErrorMeta,
): RepositoryError {
  const target = extractPrismaTarget(error);
  const options: RepositoryErrorOptions = {
    cause: error,
    meta: target ? { ...meta, field: target } : meta,
  };

  // P2010: la consulta cruda falló. Prisma puede adjuntar el SQLSTATE real en
  // `meta.code`; si existe, se usa para dar un error más preciso.
  if (error.code === 'P2010') {
    const sqlState = readRawQuerySqlState(error.meta);
    if (sqlState) {
      const mapped = mapPostgresSqlState(sqlState, options);
      if (mapped) return mapped;
    }
    return RepositoryError.unknown(fallback, options);
  }

  switch (error.code) {
    // Restricciones e integridad
    case 'P2002':
      return RepositoryError.duplicate('El registro ya existe', options);
    case 'P2003':
      return RepositoryError.foreignKey(
        'Violación de integridad referencial',
        options,
      );
    case 'P2001':
    case 'P2025':
      return RepositoryError.notFound('Registro no encontrado', options);
    case 'P2015':
    case 'P2018':
      return RepositoryError.foreignKey(
        'No se encontraron los registros relacionados requeridos',
        options,
      );

    // Conexión / concurrencia
    case 'P2024':
      return RepositoryError.timeout(
        'Tiempo de espera agotado al obtener una conexión de la base de datos',
        options,
      );
    case 'P2028':
    case 'P2034':
      return RepositoryError.unavailable(
        'Conflicto o interrupción de transacción; reintente la operación',
        options,
      );
    case 'P2031':
      return RepositoryError.unavailable(
        'La base de datos no está configurada correctamente',
        options,
      );
    case 'P2037':
      return RepositoryError.unavailable(
        'Demasiadas conexiones abiertas a la base de datos',
        options,
      );

    // Datos de entrada inválidos
    case 'P2000':
      return RepositoryError.validation(
        'El valor excede la longitud permitida por la base de datos',
        options,
      );
    case 'P2004':
      return RepositoryError.validation(
        'Una restricción de la base de datos no se cumplió',
        options,
      );
    case 'P2006':
    case 'P2007':
    case 'P2009':
    case 'P2011':
    case 'P2012':
    case 'P2013':
    case 'P2014':
    case 'P2017':
    case 'P2019':
    case 'P2020':
    case 'P2029':
    case 'P2033':
      return RepositoryError.validation(
        'Datos inválidos para la base de datos',
        options,
      );

    // Datos/esquema inconsistentes (no son culpa del usuario)
    case 'P2005':
    case 'P2023':
      return RepositoryError.unknown(
        'Los datos almacenados en la base de datos son inconsistentes',
        options,
      );
    case 'P2021':
    case 'P2022':
    case 'P2026':
    case 'P2030':
      return RepositoryError.unknown(
        'La estructura de la base de datos no coincide con el esquema',
        options,
      );
    case 'P2008':
    case 'P2016':
    case 'P2027':
      return RepositoryError.unknown(fallback, options);

    default:
      break;
  }

  // P1xxx: arranque, conexión, credenciales y configuración.
  if (error.code.startsWith('P1')) {
    if (['P1012', 'P1013', 'P1014', 'P1016'].includes(error.code)) {
      return RepositoryError.validation(
        'Configuración de la base de datos inválida',
        options,
      );
    }
    return RepositoryError.unavailable(
      'Servicio de base de datos no disponible',
      options,
    );
  }

  // P3xxx: errores del motor de migraciones.
  if (error.code.startsWith('P3')) {
    return RepositoryError.unknown(
      'Error de migración o esquema de la base de datos',
      options,
    );
  }

  // P6xxx: errores de Prisma Accelerate / servicios gestionados.
  if (error.code.startsWith('P6')) {
    return RepositoryError.unavailable(
      'Servicio de base de datos no disponible',
      options,
    );
  }

  return RepositoryError.unknown(fallback, options);
}

/** Extrae el campo/columnas afectadas por una violación de restricción. */
function extractPrismaTarget(
  error: Prisma.PrismaClientKnownRequestError,
): string | undefined {
  const target = error.meta?.target;

  if (typeof target === 'string' && target.trim().length > 0) {
    return target.trim();
  }

  if (Array.isArray(target)) {
    const fields = target.filter(
      (value): value is string => typeof value === 'string',
    );
    return fields.length > 0 ? fields.join(', ') : undefined;
  }

  if (isRecord(target)) {
    const fields = Object.values(target).filter(
      (value): value is string => typeof value === 'string',
    );
    return fields.length > 0 ? fields.join(', ') : undefined;
  }

  return undefined;
}

// ============================================================================
// PostgreSQL (SQLSTATE)
// ============================================================================

function mapPostgresSqlState(
  code: string,
  options: RepositoryErrorOptions,
): RepositoryError | null {
  // Todos los SQLSTATE de PostgreSQL tienen exactamente 5 caracteres.
  if (code.length !== 5) return null;

  switch (code) {
    case '23505':
      return RepositoryError.duplicate('El registro ya existe', options);
    case '23503':
      return RepositoryError.foreignKey(
        'Violación de integridad referencial',
        options,
      );
    case '23502':
      return RepositoryError.validation(
        'Un campo obligatorio no puede ser nulo',
        options,
      );
    case '23514':
    case '23P01':
      return RepositoryError.validation(
        'Una restricción de la base de datos no se cumplió',
        options,
      );
    case '22001':
      return RepositoryError.validation(
        'El valor excede la longitud permitida por la base de datos',
        options,
      );
    case '22003':
      return RepositoryError.validation(
        'El valor numérico está fuera del rango permitido',
        options,
      );
    case '22007':
    case '22008':
      return RepositoryError.validation(
        'El formato de fecha u hora es inválido',
        options,
      );
    case '22P02':
      return RepositoryError.validation(
        'El formato de un dato no es válido para la base de datos',
        options,
      );
    case '40001':
    case '40P01':
      return RepositoryError.unavailable(
        'Conflicto de transacción; reintente la operación',
        options,
      );
    case '57014':
      return RepositoryError.timeout(
        'La consulta fue cancelada por tiempo de espera',
        options,
      );
    case '53300':
    case '53400':
      return RepositoryError.unavailable(
        'La base de datos alcanzó su límite de conexiones o recursos',
        options,
      );
    case '08000':
    case '08001':
    case '08003':
    case '08004':
    case '08006':
    case '08007':
      return RepositoryError.unavailable(
        'No se pudo conectar con la base de datos',
        options,
      );
    case '28P01':
      return RepositoryError.unavailable(
        'Credenciales de base de datos inválidas',
        options,
      );
    case '3D000':
      return RepositoryError.unavailable(
        'La base de datos configurada no existe',
        options,
      );
    case '42501':
      return RepositoryError.unavailable(
        'Permisos insuficientes en la base de datos',
        options,
      );
    case '42P01':
    case '42703':
      return RepositoryError.unknown(
        'La estructura de la base de datos no coincide con el esquema',
        options,
      );
    case '55P03':
      return RepositoryError.unavailable(
        'El recurso está bloqueado; reintente la operación',
        options,
      );
    case 'P0002':
      return RepositoryError.notFound('Registro no encontrado', options);
    default:
      break;
  }

  // Clases SQLSTATE completas.
  if (code.startsWith('22')) {
    return RepositoryError.validation(
      'Dato inválido para la base de datos',
      options,
    );
  }
  if (code.startsWith('23')) {
    return RepositoryError.validation(
      'Restricción de integridad violada',
      options,
    );
  }
  if (code.startsWith('08')) {
    return RepositoryError.unavailable(
      'No se pudo conectar con la base de datos',
      options,
    );
  }
  if (code.startsWith('40')) {
    return RepositoryError.unavailable(
      'Conflicto de transacción; reintente la operación',
      options,
    );
  }
  if (code.startsWith('53')) {
    return RepositoryError.unavailable(
      'Recursos insuficientes en la base de datos',
      options,
    );
  }
  if (code.startsWith('54')) {
    return RepositoryError.validation(
      'Límite de la base de datos excedido',
      options,
    );
  }
  if (code.startsWith('55')) {
    return RepositoryError.unavailable(
      'El recurso no está disponible; reintente la operación',
      options,
    );
  }
  if (code.startsWith('57')) {
    return RepositoryError.timeout(
      'La operación fue interrumpida o excedió el tiempo de espera',
      options,
    );
  }
  if (code.startsWith('28')) {
    return RepositoryError.unavailable(
      'Credenciales de base de datos inválidas',
      options,
    );
  }
  if (code.startsWith('3D')) {
    return RepositoryError.unavailable(
      'La base de datos configurada no existe',
      options,
    );
  }
  if (code.startsWith('42')) {
    return RepositoryError.unknown(
      'La consulta o el esquema de la base de datos no son válidos',
      options,
    );
  }
  if (code.startsWith('P0')) {
    return RepositoryError.unknown(
      'Error interno de la base de datos',
      options,
    );
  }

  return null;
}

// ============================================================================
// MySQL / MariaDB (por si el proveedor cambia)
// ============================================================================

function mapMySqlError(
  code: string,
  options: RepositoryErrorOptions,
): RepositoryError | null {
  switch (code) {
    case '1062':
    case 'ER_DUP_ENTRY':
      return RepositoryError.duplicate('El registro ya existe', options);
    case '1451':
    case '1452':
    case 'ER_NO_REFERENCED_ROW_2':
    case 'ER_ROW_IS_REFERENCED_2':
      return RepositoryError.foreignKey(
        'Violación de integridad referencial',
        options,
      );
    case '1048':
    case 'ER_BAD_NULL_ERROR':
      return RepositoryError.validation(
        'Un campo obligatorio no puede ser nulo',
        options,
      );
    case '1406':
    case 'ER_DATA_TOO_LONG':
      return RepositoryError.validation(
        'El valor excede la longitud permitida por la base de datos',
        options,
      );
    case '1264':
    case '1265':
    case '1292':
    case '1366':
    case 'ER_TRUNCATED_WRONG_VALUE':
    case 'ER_TRUNCATED_WRONG_VALUE_FOR_FIELD':
      return RepositoryError.validation(
        'Dato inválido para la base de datos',
        options,
      );
    case '1040':
    case 'ER_CON_COUNT_ERROR':
      return RepositoryError.unavailable(
        'Demasiadas conexiones abiertas a la base de datos',
        options,
      );
    case '1205':
    case 'ER_LOCK_WAIT_TIMEOUT':
      return RepositoryError.timeout(
        'La espera por bloqueo excedió el tiempo permitido',
        options,
      );
    case '1213':
    case 'ER_LOCK_DEADLOCK':
      return RepositoryError.unavailable(
        'Conflicto de transacción; reintente la operación',
        options,
      );
    case '2002':
    case '2003':
    case '2006':
    case '2013':
    case 'PROTOCOL_CONNECTION_LOST':
      return RepositoryError.unavailable(
        'No se pudo conectar con la base de datos',
        options,
      );
    default:
      return null;
  }
}

// ============================================================================
// Errores de red, sistema operativo y otros
// ============================================================================

const TIMEOUT_CODES = new Set([
  'ETIMEDOUT',
  'ESOCKETTIMEDOUT',
  'ERR_SOCKET_CONNECTION_TIMEOUT',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT',
  'UND_ERR_SOCKET',
]);

const UNAVAILABLE_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ECONNABORTED',
  'EPIPE',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ENETDOWN',
  'ENETRESET',
  'EADDRNOTAVAIL',
  'ENOTCONN',
  'EADDRINUSE',
  'ENOENT',
  'ERR_STREAM_PREMATURE_CLOSE',
  'PROTOCOL_CONNECTION_LOST',
  'ER_CON_COUNT_ERROR',
  'ER_SERVER_SHUTDOWN',
]);

const TLS_CODES = new Set([
  'CERT_HAS_EXPIRED',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'UNABLE_TO_GET_ISSUER_CERT',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'ERR_SSL_WRONG_VERSION_NUMBER',
]);

const VALIDATION_CODES = new Set([
  'ERR_INVALID_ARG_TYPE',
  'ERR_INVALID_ARG_VALUE',
  'ERR_INVALID_URL',
  'ERR_OUT_OF_RANGE',
]);

const ABORT_CODES = new Set(['ABORT_ERR']);

function mapOperationalError(
  error: unknown,
  meta?: RepositoryErrorMeta,
): RepositoryError | null {
  if (!isRecord(error)) return null;

  const options: RepositoryErrorOptions = { cause: error, meta };
  const name = typeof error.name === 'string' ? error.name : undefined;

  if (name === 'AbortError') {
    return RepositoryError.unknown('La operación fue cancelada', options);
  }

  if (name === 'TimeoutError') {
    return RepositoryError.timeout(
      'La operación excedió el tiempo de espera',
      options,
    );
  }

  const code = readErrorCode(error);
  if (!code) return null;

  const sqlState = mapPostgresSqlState(code, options);
  if (sqlState) return sqlState;

  const mysql = mapMySqlError(code, options);
  if (mysql) return mysql;

  if (TIMEOUT_CODES.has(code)) {
    return RepositoryError.timeout(
      'La operación excedió el tiempo de espera',
      options,
    );
  }

  if (UNAVAILABLE_CODES.has(code)) {
    return RepositoryError.unavailable(
      'No se pudo conectar con la base de datos',
      options,
    );
  }

  if (TLS_CODES.has(code)) {
    return RepositoryError.unavailable(
      'Error de seguridad en la conexión con la base de datos',
      options,
    );
  }

  if (VALIDATION_CODES.has(code)) {
    return RepositoryError.validation(
      'Datos inválidos para la base de datos',
      options,
    );
  }

  if (ABORT_CODES.has(code)) {
    return RepositoryError.unknown('La operación fue cancelada', options);
  }

  return null;
}

/**
 * SQLSTATE of a failed raw query. With a driver adapter, Prisma 7 nests it in
 * `meta.driverAdapterError.cause.originalCode`.
 */
function readRawQuerySqlState(meta: unknown): string | undefined {
  if (!isRecord(meta)) return undefined;

  const adapterError = meta.driverAdapterError;
  const cause = isRecord(adapterError) ? adapterError.cause : undefined;

  if (isRecord(cause) && typeof cause.originalCode === 'string') {
    return cause.originalCode.trim().toUpperCase();
  }

  return readErrorCode(meta);
}

function readErrorCode(error: Record<string, unknown>): string | undefined {
  const candidate = error.code ?? error.sqlState ?? error.errno;

  if (typeof candidate === 'string' && candidate.trim().length > 0) {
    return candidate.trim().toUpperCase();
  }

  if (typeof candidate === 'number' && Number.isFinite(candidate)) {
    return String(candidate);
  }

  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

const TRANSACTION_API_CODES = new Set(['P2028', 'P2034']);

/**
 * Interrupted interactive transaction. Prisma 7 throws P2028 as a
 * `TransactionManagerError`, not as a `PrismaClientKnownRequestError`, so it
 * is matched by `code`.
 */
export function isTransactionApiError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' && TRANSACTION_API_CODES.has(code);
}
