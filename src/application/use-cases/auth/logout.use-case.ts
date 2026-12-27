import { ApplicationError } from 'src/application/errors/application.error';
import { UserSessionRepository } from 'src/domain/repositories/user-session.repository';
import { Result } from 'src/shared/result';
import { fromRepositoryError } from 'src/application/errors/error.mapper';
import { AppLogger } from 'src/application/shared/app-logger';
import { logSafely } from 'src/application/shared/log-safely';

/**
 * Closes the session of the device that makes the request. The user's other
 * devices stay logged in. JwtAuthGuard rejects the access token of the closed
 * session from the next request on.
 *
 * Idempotent: if the session was already closed (logout twice, evicted by a
 * newer login), it answers success, because the device is already out.
 */
export class LogoutUseCase {
  constructor(
    private readonly sessionRepository: UserSessionRepository,
    private readonly logger: AppLogger,
  ) {}

  /**
   * @param userId `sub` of the access token.
   * @param sessionId `sessionId` of the access token.
   */
  async execute(
    userId: string,
    sessionId: string,
  ): Promise<Result<void, ApplicationError>> {
    const closeResult = await this.sessionRepository.close(sessionId, userId);

    if (closeResult.isFailure()) {
      return Result.fail(fromRepositoryError(closeResult.getError()));
    }

    this.logSucceeded(closeResult.getValue());
    return Result.ok(undefined);
  }

  /**
   * `auth.logout.succeeded` (info). The logger adds the userId of the actor
   * from the request context. `sessionClosed = false`: the session was already
   * closed.
   */
  private logSucceeded(sessionClosed: boolean): void {
    logSafely(this.logger, 'info', 'auth.logout.succeeded', () => ({
      sessionClosed,
    }));
  }
}
