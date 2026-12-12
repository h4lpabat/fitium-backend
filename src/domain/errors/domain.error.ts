export type DomainErrorCode =
  | 'VALIDATION'
  | 'NOT_FOUND'
  | 'ALREADY_ACTIVE'
  | 'ALREADY_INACTIVE'
  | 'INVALID_STATE'
  | 'INVALID_AMOUNT'
  | 'PAYMENT_METHOD_NOT_ACCEPTED';

export interface DomainErrorOptions {
  cause?: unknown;
  details?: Record<string, unknown>;
}

export class DomainError extends Error {
  public readonly details?: Record<string, unknown>;

  constructor(
    message: string,
    public readonly code: DomainErrorCode = 'VALIDATION',
    options?: DomainErrorOptions,
  ) {
    super(message, options);
    this.name = 'DomainError';
    this.details = options?.details;
  }

  static validation(
    message: string,
    details?: Record<string, unknown>,
  ): DomainError {
    return new DomainError(message, 'VALIDATION', { details });
  }

  static notFound(
    message: string,
    details?: Record<string, unknown>,
  ): DomainError {
    return new DomainError(message, 'NOT_FOUND', { details });
  }

  static alreadyActive(
    message: string,
    details?: Record<string, unknown>,
  ): DomainError {
    return new DomainError(message, 'ALREADY_ACTIVE', { details });
  }

  static alreadyInactive(
    message: string,
    details?: Record<string, unknown>,
  ): DomainError {
    return new DomainError(message, 'ALREADY_INACTIVE', { details });
  }

  static invalidState(
    message: string,
    details?: Record<string, unknown>,
  ): DomainError {
    return new DomainError(message, 'INVALID_STATE', { details });
  }

  static invalidAmount(
    message: string,
    details?: Record<string, unknown>,
  ): DomainError {
    return new DomainError(message, 'INVALID_AMOUNT', { details });
  }
}
