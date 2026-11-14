export type ApplicationErrorKind =
  | 'VALIDATION'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'INFRASTRUCTURE'
  | 'INTERNAL';

export interface ApplicationErrorOptions {
  cause?: unknown;
  details?: unknown;
}

/**
 * Error de la capa de aplicación. `kind` decide el status HTTP (ver
 * `KIND_TO_HTTP`) y `code` es el identificador estable que ve el cliente.
 *
 * `code` es obligatorio: un valor por defecto hacía que errores 404/409
 * salieran con `INTERNAL_ERROR`. Para errores que vienen de capas inferiores
 * no se construye a mano: usar `fromRepositoryError` / `fromDomainError`.
 */
export class ApplicationError extends Error {
  public readonly details?: unknown;

  constructor(
    message: string,
    public readonly kind: ApplicationErrorKind,
    public readonly code: string,
    options?: ApplicationErrorOptions,
  ) {
    super(message, options);
    this.name = 'ApplicationError';
    this.details = options?.details;
  }

  static validation(
    message: string,
    code = 'VALIDATION_ERROR',
    details?: unknown,
  ): ApplicationError {
    return new ApplicationError(message, 'VALIDATION', code, { details });
  }

  static unauthorized(
    message = 'No autorizado',
    code = 'UNAUTHORIZED',
  ): ApplicationError {
    return new ApplicationError(message, 'UNAUTHORIZED', code);
  }

  static forbidden(
    message = 'Acceso denegado',
    code = 'FORBIDDEN',
  ): ApplicationError {
    return new ApplicationError(message, 'FORBIDDEN', code);
  }

  static notFound(
    message: string,
    code = 'NOT_FOUND',
    details?: unknown,
  ): ApplicationError {
    return new ApplicationError(message, 'NOT_FOUND', code, { details });
  }

  static conflict(
    message: string,
    code = 'CONFLICT',
    details?: unknown,
  ): ApplicationError {
    return new ApplicationError(message, 'CONFLICT', code, { details });
  }

  static infrastructure(
    message = 'Servicio temporalmente no disponible',
    code = 'DEPENDENCY_UNAVAILABLE',
    cause?: unknown,
  ): ApplicationError {
    return new ApplicationError(message, 'INFRASTRUCTURE', code, { cause });
  }

  static internal(
    message = 'Error interno del servidor',
    code = 'INTERNAL_ERROR',
    cause?: unknown,
  ): ApplicationError {
    return new ApplicationError(message, 'INTERNAL', code, { cause });
  }
}
