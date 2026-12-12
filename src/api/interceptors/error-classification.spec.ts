import { ApplicationErrorKind } from 'src/application/errors/application.error';
import {
  fromDomainError,
  fromRepositoryError,
} from 'src/application/errors/error.mapper';
import { DomainError, DomainErrorCode } from 'src/domain/errors/domain.error';
import {
  RepositoryError,
  RepositoryErrorCode,
} from 'src/domain/errors/repository.error';
import { toHttp } from './to-http.testspec';

describe('Clasificación de errores (I-10)', () => {
  describe('fromRepositoryError: RepositoryErrorCode → kind → HTTP', () => {
    const table: [RepositoryErrorCode, ApplicationErrorKind, number][] = [
      ['DUPLICATE', 'CONFLICT', 409],
      ['FOREIGN_KEY', 'CONFLICT', 409],
      ['INSUFFICIENT_STOCK', 'CONFLICT', 409],
      ['NOT_FOUND', 'NOT_FOUND', 404],
      ['VALIDATION', 'VALIDATION', 400],
      ['UNAVAILABLE', 'INFRASTRUCTURE', 503],
      ['TIMEOUT', 'INFRASTRUCTURE', 503],
      ['UNKNOWN', 'INTERNAL', 500],
    ];

    it.each(table)('%s → %s (%i)', (code, kind, status) => {
      const repoError = new RepositoryError('detalle interno', code);

      const appError = fromRepositoryError(repoError);

      expect(appError.kind).toBe(kind);
      expect(appError.code).toBe(code);
      expect(appError.cause).toBe(repoError);

      const http = toHttp(appError);
      expect(http.status).toBe(status);
      expect(http.body.code).toBe(code);
    });

    it('no expone el mensaje interno en 5xx', () => {
      const http = toHttp(
        fromRepositoryError(RepositoryError.unavailable('ECONNREFUSED 5432')),
      );

      expect(http.body.message).not.toContain('5432');
    });
  });

  describe('fromDomainError: DomainErrorCode → kind → HTTP', () => {
    const table: [DomainErrorCode, ApplicationErrorKind, number][] = [
      ['VALIDATION', 'VALIDATION', 400],
      ['INVALID_AMOUNT', 'VALIDATION', 400],
      ['PAYMENT_METHOD_NOT_ACCEPTED', 'VALIDATION', 400],
      ['NOT_FOUND', 'NOT_FOUND', 404],
      ['ALREADY_ACTIVE', 'CONFLICT', 409],
      ['ALREADY_INACTIVE', 'CONFLICT', 409],
      ['INVALID_STATE', 'CONFLICT', 409],
    ];

    it.each(table)('%s → %s (%i)', (code, kind, status) => {
      const domainError = new DomainError('regla', code);

      const appError = fromDomainError(domainError);

      expect(appError.kind).toBe(kind);
      expect(appError.code).toBe(code);
      expect(appError.cause).toBe(domainError);
      expect(toHttp(appError).status).toBe(status);
    });
  });
});
