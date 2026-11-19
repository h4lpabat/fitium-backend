import { ApplicationError } from 'src/application/errors/application.error';
import {
  AuthErrorCode,
  UserErrorCode,
} from 'src/application/errors/error-codes';
import { AppLogger } from 'src/application/shared/app-logger';
import { User } from 'src/domain/entities/user.entity';
import { UserRepository } from 'src/domain/repositories/user.repository';
import { Result } from 'src/shared/result';
import {
  fromDomainError,
  fromRepositoryError,
} from 'src/application/errors/error.mapper';
import { logSafely } from 'src/application/shared/log-safely';

export interface ChangeUserStatusInput {
  /** Usuario cuyo estado se cambia (`:id` de la ruta). */
  targetUserId: string;
  /** Usuario autenticado que hace la petición (`sub` del access token). */
  actorUserId: string;
  /** Estado pedido de forma explícita: nunca se alterna. */
  isActive: boolean;
}

type UserStatus = 'active' | 'inactive';

type StatusChangeRejection =
  | 'self_deactivation'
  | 'last_active_user'
  | 'actor_inactive';

/**
 * Activa o desactiva un usuario.
 *
 * Control de acceso: el sistema NO tiene roles; todos los usuarios son
 * administradores, así que cualquier usuario autenticado puede cambiar el
 * estado de otro. La autorización por roles (C-01) queda fuera de este caso de
 * uso. Las reglas que sí se aplican:
 *   - Nadie puede desactivarse a sí mismo (409 USER_CANNOT_DEACTIVATE_SELF).
 *   - No se puede desactivar al último usuario activo (409
 *     USER_LAST_ACTIVE_USER): sin usuarios activos no hay forma de recuperar el
 *     acceso por la API.
 *   - Pedir el estado que ya tiene responde 409 ALREADY_ACTIVE /
 *     ALREADY_INACTIVE.
 *
 * Sesiones:
 *   - Desactivar revoca todas las sesiones en la misma sentencia
 *     (`tokenVersion + 1`, hash y expiración del refresh a null).
 *   - Activar no restaura sesiones (también sube la versión y deja el hash a
 *     null): el usuario debe volver a iniciar sesión.
 */
export class ChangeUserStatusUseCase {
  constructor(
    private readonly userRepository: UserRepository,
    private readonly logger: AppLogger,
  ) {}

  async execute(
    input: ChangeUserStatusInput,
  ): Promise<Result<void, ApplicationError>> {
    const userResult = await this.userRepository.findById(input.targetUserId);

    if (userResult.isFailure()) {
      return Result.fail(fromRepositoryError(userResult.getError()));
    }

    const user = userResult.getValue();

    if (user === null || user.id === null) {
      return Result.fail(
        ApplicationError.notFound(
          'Usuario no encontrado',
          UserErrorCode.NOT_FOUND,
        ),
      );
    }

    if (input.isActive) {
      return this.activate(user.id, user);
    }

    return this.deactivate(user.id, input.actorUserId, user);
  }

  private async activate(
    userId: string,
    user: User,
  ): Promise<Result<void, ApplicationError>> {
    const transition = this.validateTransition(user, true);
    if (transition) return Result.fail(transition);

    const activated =
      await this.userRepository.activateAndRevokeSessions(userId);

    if (activated.isFailure()) {
      return Result.fail(fromRepositoryError(activated.getError()));
    }

    if (!activated.getValue()) {
      // Otra petición lo activó entre la lectura y la escritura.
      return Result.fail(
        ApplicationError.conflict(
          'El usuario ya está activado',
          UserErrorCode.ALREADY_ACTIVE,
        ),
      );
    }

    this.logChanged(userId, 'inactive', 'active');
    return Result.ok(undefined);
  }

  private async deactivate(
    userId: string,
    actorUserId: string,
    user: User,
  ): Promise<Result<void, ApplicationError>> {
    // Comparar con el id canónico leído de la BD (minúsculas), no con el `:id`
    // crudo: un UUID en mayúsculas apunta a la misma fila.
    if (userId === normalizeId(actorUserId)) {
      this.logRejected(userId, 'self_deactivation');
      return Result.fail(this.selfDeactivation());
    }

    const transition = this.validateTransition(user, false);
    if (transition) return Result.fail(transition);

    const outcome = await this.userRepository.deactivateAndRevokeSessions(
      userId,
      actorUserId,
    );

    if (outcome.isFailure()) {
      return Result.fail(fromRepositoryError(outcome.getError()));
    }

    switch (outcome.getValue()) {
      case 'DEACTIVATED':
        this.logChanged(userId, 'active', 'inactive');
        return Result.ok(undefined);
      case 'SELF':
        this.logRejected(userId, 'self_deactivation');
        return Result.fail(this.selfDeactivation());
      case 'ALREADY_INACTIVE':
        return Result.fail(
          ApplicationError.conflict(
            'El usuario ya está desactivado',
            UserErrorCode.ALREADY_INACTIVE,
          ),
        );
      case 'LAST_ACTIVE_USER':
        this.logRejected(userId, 'last_active_user');
        return Result.fail(
          ApplicationError.conflict(
            'No se puede desactivar al último usuario activo',
            UserErrorCode.LAST_ACTIVE_USER,
          ),
        );
      case 'ACTOR_INACTIVE':
        this.logRejected(userId, 'actor_inactive');
        return Result.fail(
          ApplicationError.forbidden(
            'La cuenta está desactivada',
            AuthErrorCode.INACTIVE_ACCOUNT,
          ),
        );
      default:
        return Result.fail(
          ApplicationError.internal(
            'No se pudo cambiar el estado del usuario',
            'INTERNAL_ERROR',
          ),
        );
    }
  }

  /**
   * Reglas de dominio: estado distinto del actual (`activate`/`deactivate`
   * devuelven ALREADY_ACTIVE / ALREADY_INACTIVE → 409) y tope de tokenVersion
   * (`revokeTokens`), porque ambas transiciones incrementan la versión.
   */
  private validateTransition(
    user: User,
    toActive: boolean,
  ): ApplicationError | null {
    const transition = toActive ? user.activate() : user.deactivate();
    if (transition.isFailure()) {
      return fromDomainError(transition.getError());
    }

    const revoked = user.revokeTokens();
    if (revoked.isFailure()) {
      return fromDomainError(revoked.getError());
    }

    return null;
  }

  /**
   * `user.status.changed` (info), después de confirmar la escritura. El actor
   * (userId) lo añade el logger desde el contexto de la petición.
   */
  private logChanged(
    targetUserId: string,
    from: UserStatus,
    to: UserStatus,
  ): void {
    logSafely(this.logger, 'info', 'user.status.changed', () => ({
      targetUserId,
      from,
      to,
    }));
  }

  /**
   * `user.status.change_rejected` (warn) solo para rechazos con valor de
   * auditoría (reglas de protección del acceso). Los 404 y los "ya está en ese
   * estado" no se registran: ya constan en el log de acceso.
   */
  private logRejected(
    targetUserId: string,
    reason: StatusChangeRejection,
  ): void {
    logSafely(this.logger, 'warn', 'user.status.change_rejected', () => ({
      targetUserId,
      reason,
    }));
  }

  private selfDeactivation(): ApplicationError {
    return ApplicationError.conflict(
      'No puedes desactivar tu propio usuario',
      UserErrorCode.CANNOT_DEACTIVATE_SELF,
    );
  }
}

function normalizeId(id: string | null | undefined): string {
  return typeof id === 'string' ? id.trim().toLowerCase() : '';
}
