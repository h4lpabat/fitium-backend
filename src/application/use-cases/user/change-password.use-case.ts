import { Result } from 'src/shared/result';
import { ApplicationError } from 'src/application/errors/application.error';
import {
  fromDomainError,
  fromRepositoryError,
} from 'src/application/errors/error.mapper';
import { AuthErrorCode } from 'src/application/errors/error-codes';
import { AppLogger } from 'src/application/shared/app-logger';
import { UserRepository } from 'src/domain/repositories/user.repository';
import { PasswordHasher } from 'src/domain/services/password-hasher.service';
import { Password } from 'src/domain/value-objects/password.vo';
import { logSafely } from 'src/application/shared/log-safely';

export interface ChangePasswordInput {
  currentPassword: string;
  newPassword: string;
}

/**
 * Cambia la contraseña del usuario y cierra TODAS sus sesiones, incluida la
 * actual: en una sola sentencia se guarda el nuevo hash, se incrementa
 * `tokenVersion` y se borran hash y expiración del refresh. El access token con
 * el que se hizo la petición deja de ser válido de inmediato (JwtAuthGuard) y el
 * refresh responde 401 AUTH_SESSION_REVOKED: el cliente debe volver a iniciar
 * sesión con la contraseña nueva.
 *
 * La escritura está condicionada al hash de contraseña verificado: si otro
 * cambio de contraseña ganó la carrera, responde 409
 * AUTH_PASSWORD_CHANGE_CONFLICT sin modificar nada.
 */
export class ChangePasswordUseCase {
  constructor(
    private readonly _userRepository: UserRepository,
    private readonly _passwordHasher: PasswordHasher,
    private readonly _logger: AppLogger,
  ) {}

  async execute(
    id: string,
    input: ChangePasswordInput,
  ): Promise<Result<void, ApplicationError>> {
    const userResult = await this._userRepository.findById(id);

    if (userResult.isFailure()) {
      return Result.fail(fromRepositoryError(userResult.getError()));
    }

    const user = userResult.getValue();

    if (!user) {
      return Result.fail(
        ApplicationError.notFound(
          'El usuario no existe',
          AuthErrorCode.USER_NOT_FOUND,
        ),
      );
    }

    let matchPasswords = false;
    let equalPasswords = false;

    try {
      matchPasswords = await this._passwordHasher.compare(
        input.currentPassword,
        user.passwordHash,
      );

      equalPasswords =
        matchPasswords &&
        (await this._passwordHasher.compare(
          input.newPassword,
          user.passwordHash,
        ));
    } catch (cause) {
      return Result.fail(
        ApplicationError.infrastructure(
          'No se pudo verificar la contraseña',
          AuthErrorCode.PASSWORD_VERIFY_FAILED,
          cause,
        ),
      );
    }

    if (!matchPasswords) {
      // Posible uso de un access token robado para fijar otra contraseña.
      this.logRejected(user.id as string, 'bad_current_password');
      return Result.fail(
        ApplicationError.unauthorized(
          'La contraseña actual es incorrecta',
          AuthErrorCode.INVALID_CURRENT_PASSWORD,
        ),
      );
    }

    if (equalPasswords) {
      return Result.fail(
        ApplicationError.validation(
          'La nueva contraseña no puede ser igual a la actual',
          AuthErrorCode.PASSWORD_REUSED,
        ),
      );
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

    const changeResult = user.changePasswordHash(passwordHash);
    if (changeResult.isFailure()) {
      return Result.fail(fromDomainError(changeResult.getError()));
    }

    // Comprobación de invariantes del dominio (tope de tokenVersion): cambiar
    // la contraseña revoca todas las sesiones.
    const revoked = changeResult.getValue().revokeTokens();
    if (revoked.isFailure()) {
      return Result.fail(fromDomainError(revoked.getError()));
    }

    // Escritura atómica de solo los campos afectados. No se usa `update` con
    // la entidad leída antes de bcrypt: reescribiría tokenVersion y el hash del
    // refresh con valores viejos (resucitando tokens revocados o deshaciendo
    // una rotación concurrente).
    const updateResult =
      await this._userRepository.changePasswordAndRevokeSessions(
        user.id as string,
        user.passwordHash,
        revoked.getValue().passwordHash,
      );

    if (updateResult.isFailure()) {
      return Result.fail(fromRepositoryError(updateResult.getError()));
    }

    if (!updateResult.getValue()) {
      this.logRejected(user.id as string, 'concurrent_change');
      return Result.fail(
        ApplicationError.conflict(
          'La contraseña cambió durante la operación, inténtalo de nuevo',
          AuthErrorCode.PASSWORD_CHANGE_CONFLICT,
        ),
      );
    }

    // `changedBy`: hoy solo existe el cambio por el propio usuario (el
    // controlador exige `sub === :id`); el campo deja explícita la semántica
    // por si se añade un restablecimiento por un administrador.
    logSafely(this._logger, 'info', 'user.password.changed', () => ({
      targetUserId: user.id,
      changedBy: 'self',
    }));
    return Result.ok(undefined);
  }

  /**
   * `user.password.change_rejected` (warn). Nunca contraseñas ni hashes. Las
   * validaciones (nueva = actual, contraseña débil) no se registran.
   */
  private logRejected(
    targetUserId: string,
    reason: 'bad_current_password' | 'concurrent_change',
  ): void {
    logSafely(this._logger, 'warn', 'user.password.change_rejected', () => ({
      targetUserId,
      reason,
    }));
  }
}
