import { Result } from 'src/shared/result';
import { RepositoryError } from '../errors/repository.error';

export type ConsumeResetTokenOutcome = 'RESET' | 'INVALID';

export interface PasswordResetTokenRepository {
  /**
   * Transaction: mark every unused token of `userId` as used (`usedAt = now`),
   * then insert the new one.
   */
  issue(
    userId: string,
    tokenHash: string,
    expiresAt: Date,
    now: Date,
  ): Promise<Result<void, RepositoryError>>;

  /** `createdAt` of the user's most recent token, or null. */
  findLatestIssuedAt(
    userId: string,
  ): Promise<Result<Date | null, RepositoryError>>;

  /**
   * Transaction: token unused and not expired -> `usedAt = now`; active user ->
   * new `passwordHash`, `tokenVersion + 1`, refresh fields null, and every
   * other unused token of that user -> `usedAt = now`. Otherwise roll back and
   * return 'INVALID'.
   */
  consumeAndSetPassword(
    tokenHash: string,
    newPasswordHash: string,
    now: Date,
  ): Promise<Result<ConsumeResetTokenOutcome, RepositoryError>>;
}
