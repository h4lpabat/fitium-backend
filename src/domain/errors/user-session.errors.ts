import { DomainError } from './domain.error';

/** Domain error catalog of the `UserSession` entity. */
export const UserSessionErrors = {
  invalidId(field: 'id' | 'userId'): DomainError {
    return DomainError.validation('El identificador de la sesión es inválido', {
      field,
    });
  },

  invalidTokenVersion(): DomainError {
    return DomainError.validation('La versión de la sesión es inválida', {
      field: 'tokenVersion',
    });
  },

  invalidRefreshTokenHash(): DomainError {
    return DomainError.validation('Hash de token de refresco inválido', {
      field: 'refreshTokenHash',
    });
  },

  expirationNotInFuture(): DomainError {
    return DomainError.validation(
      'La fecha de expiración de la sesión debe ser válida y futura',
      { field: 'expiresAt' },
    );
  },
} as const;
