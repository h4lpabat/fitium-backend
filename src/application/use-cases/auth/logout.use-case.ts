import { ApplicationError } from 'src/application/errors/application.error';
import { UserRepository } from 'src/domain/repositories/user.repository';
import { Result } from 'src/shared/result';
import {
  fromDomainError,
  fromRepositoryError,
} from 'src/application/errors/error.mapper';
import { AppLogger } from 'src/application/shared/app-logger';
import { logSafely } from 'src/application/shared/log-safely';

/**
 * Cierra la sesión del dispositivo que hace la petición.
 *
 * La revocación se condiciona a la `tokenVersion` del access token presentado
 * (compare-and-swap): si entre la validación del guard y esta escritura otro
 * dispositivo inició sesión (versión + 1), el logout del dispositivo viejo NO
 * cierra la sesión nueva. En ese caso (y si la sesión ya estaba revocada) el
 * logout responde éxito de forma idempotente: el dispositivo ya está fuera.
 */
export class LogoutUseCase {
  constructor(
    private readonly userRepository: UserRepository,
    private readonly logger: AppLogger,
  ) {}

  /**
   * @param id `sub` del access token.
   * @param tokenVersion `tokenVersion` del access token del que hace logout.
   */
  async execute(
    id: string,
    tokenVersion: number,
  ): Promise<Result<void, ApplicationError>> {
    const userResult = await this.userRepository.findById(id);

    if (userResult.isFailure()) {
      return Result.fail(fromRepositoryError(userResult.getError()));
    }

    const user = userResult.getValue();

    if (user === null) {
      return Result.fail(ApplicationError.notFound('El usuario no existe'));
    }

    // La sesión de este token ya no es la vigente: nada que cerrar.
    if (user.tokenVersion !== tokenVersion) {
      this.logSucceeded(false);
      return Result.ok(undefined);
    }

    // Validación de invariantes del dominio (límite de tokenVersion).
    const result = user.revokeTokens();

    if (result.isFailure()) {
      return Result.fail(fromDomainError(result.getError()));
    }

    // Revocación atómica en BD (tokenVersion + 1, hash y expiración a null)
    // condicionada a la versión del token que hace logout. `false` significa
    // que la sesión de este dispositivo ya había sido reemplazada (login en
    // otro dispositivo) o revocada: no se toca la sesión vigente y se responde
    // éxito igualmente.
    const saveResult = await this.userRepository.revokeAllSessions(
      id,
      tokenVersion,
    );

    if (saveResult.isFailure()) {
      return Result.fail(fromRepositoryError(saveResult.getError()));
    }

    this.logSucceeded(saveResult.getValue());
    return Result.ok(undefined);
  }

  /**
   * `auth.logout.succeeded` (info). El userId del actor lo añade el logger desde
   * el contexto de la petición. `sessionClosed = false`: el logout fue
   * idempotente (la sesión de este token ya había sido reemplazada o revocada).
   */
  private logSucceeded(sessionClosed: boolean): void {
    logSafely(this.logger, 'info', 'auth.logout.succeeded', () => ({
      sessionClosed,
    }));
  }
}
