import { ApplicationError, ApplicationErrorKind } from './application.error';
import { DomainError, DomainErrorCode } from 'src/domain/errors/domain.error';
import {
  RepositoryError,
  RepositoryErrorCode,
} from 'src/domain/errors/repository.error';

const REPOSITORY_KIND: Record<RepositoryErrorCode, ApplicationErrorKind> = {
  DUPLICATE: 'CONFLICT',
  NOT_FOUND: 'NOT_FOUND',
  FOREIGN_KEY: 'CONFLICT',
  VALIDATION: 'VALIDATION',
  UNAVAILABLE: 'INFRASTRUCTURE',
  TIMEOUT: 'INFRASTRUCTURE',
  INSUFFICIENT_STOCK: 'CONFLICT',
  UNKNOWN: 'INTERNAL',
};

const DOMAIN_KIND: Record<DomainErrorCode, ApplicationErrorKind> = {
  VALIDATION: 'VALIDATION',
  NOT_FOUND: 'NOT_FOUND',
  ALREADY_ACTIVE: 'CONFLICT',
  ALREADY_INACTIVE: 'CONFLICT',
  INVALID_STATE: 'CONFLICT',
  INVALID_AMOUNT: 'VALIDATION',
  PAYMENT_METHOD_NOT_ACCEPTED: 'VALIDATION',
};

export function fromRepositoryError(error: RepositoryError): ApplicationError {
  const kind = REPOSITORY_KIND[error.code];

  const message =
    error.code === 'UNAVAILABLE' || error.code === 'TIMEOUT'
      ? 'Servicio temporalmente no disponible'
      : error.code === 'UNKNOWN'
        ? 'Error interno del servidor'
        : error.message;

  return new ApplicationError(message, kind, error.code, { cause: error });
}

export function fromDomainError(error: DomainError): ApplicationError {
  return new ApplicationError(
    error.message,
    DOMAIN_KIND[error.code],
    error.code,
    { cause: error },
  );
}
