import { ApplicationError } from 'src/application/errors/application.error';
import { AuthErrorCode } from 'src/application/errors/error-codes';
import {
  fromDomainError,
  fromRepositoryError,
} from 'src/application/errors/error.mapper';
import { AppLogger } from 'src/application/shared/app-logger';
import { logSafely } from 'src/application/shared/log-safely';
import { PasswordResetTokenRepository } from 'src/domain/repositories/password-reset-token.repository';
import { PasswordHasher } from 'src/domain/services/password-hasher.service';
import { Password } from 'src/domain/value-objects/password.vo';
import { Result } from 'src/shared/result';
import {
  hashPasswordResetToken,
  isWellFormedPasswordResetToken,
} from './password-reset-token';

export interface ResetPasswordInput {
  token: string;
  newPassword: string;
}

/**
 * Sets a new password from a single-use reset link. The repository consumes the
 * token and writes the password (revoking every session) in one transaction, so
 * a link used twice changes the password only once.
 */
export class ResetPasswordUseCase {
  constructor(
    private readonly _tokens: PasswordResetTokenRepository,
    private readonly _passwordHasher: PasswordHasher,
    private readonly _logger: AppLogger,
    private readonly _clock: () => Date = () => new Date(),
  ) {}

  async execute(
    input: ResetPasswordInput,
  ): Promise<Result<void, ApplicationError>> {
    if (!isWellFormedPasswordResetToken(input.token)) {
      return Result.fail(this.invalidLinkError());
    }

    const passwordResult = Password.create(input.newPassword);
    if (passwordResult.isFailure()) {
      return Result.fail(fromDomainError(passwordResult.getError()));
    }

    let passwordHash: string;

    try {
      passwordHash = await this._passwordHasher.hash(
        passwordResult.getValue().getValue(),
      );
    } catch (cause) {
      return Result.fail(
        ApplicationError.infrastructure(
          'No se pudo actualizar la contraseña',
          AuthErrorCode.PASSWORD_HASH_FAILED,
          cause,
        ),
      );
    }

    // The clock is read after hashing so a token that expires meanwhile is
    // still rejected.
    const consumeResult = await this._tokens.consumeAndSetPassword(
      hashPasswordResetToken(input.token),
      passwordHash,
      this._clock(),
    );

    if (consumeResult.isFailure()) {
      return Result.fail(fromRepositoryError(consumeResult.getError()));
    }

    if (consumeResult.getValue() === 'INVALID') {
      logSafely(this._logger, 'warn', 'auth.password_reset.rejected', () => ({
        reason: 'invalid_token',
      }));
      return Result.fail(this.invalidLinkError());
    }

    logSafely(this._logger, 'info', 'auth.password_reset.completed');
    return Result.ok(undefined);
  }

  private invalidLinkError(): ApplicationError {
    return ApplicationError.validation(
      'El enlace no es válido o ya venció. Pide uno nuevo.',
      AuthErrorCode.PASSWORD_RESET_TOKEN_INVALID,
    );
  }
}
