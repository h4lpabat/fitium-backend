/**
 * Test doubles for the password reset specs (the `-spec.ts` suffix keeps the
 * file out of the build without Jest running it as a suite).
 */
import { EmailSender, OutgoingEmail } from 'src/application/ports/email-sender';
import { RepositoryError } from 'src/domain/errors/repository.error';
import {
  ConsumeResetTokenOutcome,
  PasswordResetTokenRepository,
} from 'src/domain/repositories/password-reset-token.repository';
import { Result } from 'src/shared/result';

export interface IssuedResetToken {
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  createdAt: Date;
  usedAt: Date | null;
}

export class InMemoryPasswordResetTokenRepository implements PasswordResetTokenRepository {
  readonly tokens: IssuedResetToken[] = [];
  /** Password hashes written by consumed tokens, by user id. */
  readonly passwordHashes = new Map<string, string>();
  /** Users deactivated after their link was issued. */
  readonly inactiveUserIds = new Set<string>();
  /** When set, every operation fails with this error. */
  failure: RepositoryError | null = null;

  async issue(
    userId: string,
    tokenHash: string,
    expiresAt: Date,
    now: Date,
  ): Promise<Result<void, RepositoryError>> {
    if (this.failure) return Result.fail(this.failure);
    this.tokens
      .filter((token) => token.userId === userId && token.usedAt === null)
      .forEach((token) => (token.usedAt = now));
    this.tokens.push({
      userId,
      tokenHash,
      expiresAt,
      createdAt: now,
      usedAt: null,
    });
    return Result.ok(undefined);
  }

  async findLatestIssuedAt(
    userId: string,
  ): Promise<Result<Date | null, RepositoryError>> {
    if (this.failure) return Result.fail(this.failure);
    const issuedAt = this.tokens
      .filter((token) => token.userId === userId)
      .map((token) => token.createdAt.getTime());
    return Result.ok(
      issuedAt.length > 0 ? new Date(Math.max(...issuedAt)) : null,
    );
  }

  async consumeAndSetPassword(
    tokenHash: string,
    newPasswordHash: string,
    now: Date,
  ): Promise<Result<ConsumeResetTokenOutcome, RepositoryError>> {
    if (this.failure) return Result.fail(this.failure);
    const match = this.tokens.find(
      (token) =>
        token.tokenHash === tokenHash &&
        token.usedAt === null &&
        token.expiresAt > now,
    );
    if (!match || this.inactiveUserIds.has(match.userId)) {
      return Result.ok('INVALID');
    }
    match.usedAt = now;
    this.passwordHashes.set(match.userId, newPasswordHash);
    return Result.ok('RESET');
  }
}

export class FakeEmailSender extends EmailSender {
  readonly sent: OutgoingEmail[] = [];
  /** When set, `send` rejects with this error. */
  failure: Error | null = null;
  /** When true, `send` never settles (a hanging SMTP server). */
  hangs = false;

  async send(email: OutgoingEmail): Promise<void> {
    if (this.hangs) await new Promise<void>(() => undefined);
    if (this.failure) throw this.failure;
    this.sent.push(email);
  }
}
