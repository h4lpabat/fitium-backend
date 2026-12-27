import { Result } from 'src/shared/result';
import { UserSession } from '../entities/user-session.entity';
import { RepositoryError } from '../errors/repository.error';

export interface UserSessionRepository {
  /**
   * Transaction that opens a session (login) without closing the user's other
   * devices:
   * 1. Locks the user row, only if it is active and its version is still
   *    `session.tokenVersion`. This serializes the logins of the same user and
   *    makes them conflict with password changes and deactivations.
   * 2. Deletes the user's expired sessions and those of another version.
   * 3. Deletes the least recently used ones, so that at most
   *    `MAX_SESSIONS_PER_USER` exist after inserting.
   * 4. Inserts `session`.
   * @returns `false`, without writing anything, if the user was deactivated or
   * its version changed since the login read it.
   */
  open(session: UserSession): Promise<Result<boolean, RepositoryError>>;

  /** `null` if it does not exist or belongs to another user. */
  findByIdAndUserId(
    sessionId: string,
    userId: string,
  ): Promise<Result<UserSession | null, RepositoryError>>;

  /**
   * Atomic refresh token rotation (compare-and-swap): stores the hash,
   * expiration and last use of `renewed` only if the row still has
   * `expectedOldHash`, is not expired, and its version is still that of an
   * active user.
   * @returns `true` if this caller won the rotation; `false` if another refresh
   * already rotated the token or the session was closed or revoked.
   */
  rotate(
    renewed: UserSession,
    expectedOldHash: string,
  ): Promise<Result<boolean, RepositoryError>>;

  /**
   * Closes one session of that user; the others stay open.
   * @returns `false` if it was already closed (or belongs to another user).
   */
  close(
    sessionId: string,
    userId: string,
  ): Promise<Result<boolean, RepositoryError>>;
}
