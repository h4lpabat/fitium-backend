export type RepositoryErrorCode =
  | 'DUPLICATE'
  | 'NOT_FOUND'
  | 'FOREIGN_KEY'
  | 'VALIDATION'
  | 'UNAVAILABLE'
  | 'TIMEOUT'
  | 'INSUFFICIENT_STOCK'
  | 'UNKNOWN';

export type RepositoryOperation =
  'create' | 'read' | 'update' | 'delete' | 'transaction';

export interface RepositoryErrorMeta {
  entity?: string;
  field?: string;
  operation?: RepositoryOperation;
}

export interface RepositoryErrorOptions {
  cause?: unknown;
  meta?: RepositoryErrorMeta;
}

export class RepositoryError extends Error {
  public readonly meta?: RepositoryErrorMeta;

  constructor(
    message: string,
    public readonly code: RepositoryErrorCode = 'UNKNOWN',
    options?: RepositoryErrorOptions,
  ) {
    super(message, options);
    this.name = 'RepositoryError';
    this.meta = options?.meta;
  }

  static duplicate(
    message = 'El registro ya existe',
    options?: RepositoryErrorOptions,
  ): RepositoryError {
    return new RepositoryError(message, 'DUPLICATE', options);
  }

  static notFound(
    message = 'Registro no encontrado',
    options?: RepositoryErrorOptions,
  ): RepositoryError {
    return new RepositoryError(message, 'NOT_FOUND', options);
  }

  static foreignKey(
    message = 'Violación de integridad referencial',
    options?: RepositoryErrorOptions,
  ): RepositoryError {
    return new RepositoryError(message, 'FOREIGN_KEY', options);
  }

  static validation(
    message = 'Datos de entrada inválidos para la base de datos',
    options?: RepositoryErrorOptions,
  ): RepositoryError {
    return new RepositoryError(message, 'VALIDATION', options);
  }

  static unavailable(
    message = 'Servicio no disponible',
    options?: RepositoryErrorOptions,
  ): RepositoryError {
    return new RepositoryError(message, 'UNAVAILABLE', options);
  }

  static timeout(
    message = 'Tiempo de espera agotado',
    options?: RepositoryErrorOptions,
  ): RepositoryError {
    return new RepositoryError(message, 'TIMEOUT', options);
  }

  /**
   * Una operación atómica de salida de inventario no se aplicó porque el
   * stock disponible es menor que la cantidad solicitada (o el producto no
   * existe: el `UPDATE ... WHERE stock >= n` no distingue ambos casos).
   */
  static insufficientStock(
    message = 'Stock insuficiente para el producto',
    options?: RepositoryErrorOptions,
  ): RepositoryError {
    return new RepositoryError(message, 'INSUFFICIENT_STOCK', options);
  }

  static unknown(
    message = 'Error de persistencia',
    options?: RepositoryErrorOptions,
  ): RepositoryError {
    return new RepositoryError(message, 'UNKNOWN', options);
  }
}
