import { UUID_PATTERN } from 'src/shared/constants';
import { Result } from 'src/shared/result';
import { DomainError } from '../errors/domain.error';
import { UserSessionErrors } from '../errors/user-session.errors';

/**
 * Sessions a user can keep open at once. Opening one more closes the least
 * recently used.
 */
export const MAX_SESSIONS_PER_USER = 5;

export interface UserSessionProps {
  id: string;
  userId: string;
  /** `User.tokenVersion` when the session was opened. */
  tokenVersion: number;
  /** sha256 (hex) of the only refresh token this session accepts. */
  refreshTokenHash: string;
  expiresAt: Date;
  createdAt: Date;
  /** Last login or token refresh. Plain requests do not update it. */
  lastUsedAt: Date;
}

/**
 * One device (browser, desktop app, phone) where a user is logged in.
 *
 * It is valid while it is stored, not expired, and its `tokenVersion` is still
 * the user's: raising `User.tokenVersion` closes every session at once.
 */
export class UserSession {
  private static readonly SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/;

  private constructor(private readonly _props: Readonly<UserSessionProps>) {}

  static create(
    props: Omit<UserSessionProps, 'createdAt' | 'lastUsedAt'>,
    now: Date = new Date(),
  ): Result<UserSession, DomainError> {
    if (!UUID_PATTERN.test(props.id)) {
      return Result.fail(UserSessionErrors.invalidId('id'));
    }

    if (!UUID_PATTERN.test(props.userId)) {
      return Result.fail(UserSessionErrors.invalidId('userId'));
    }

    if (!Number.isInteger(props.tokenVersion) || props.tokenVersion < 0) {
      return Result.fail(UserSessionErrors.invalidTokenVersion());
    }

    return new UserSession({
      ...props,
      createdAt: now,
      lastUsedAt: now,
    }).renew(props.refreshTokenHash, props.expiresAt, now);
  }

  /** Rebuilds a stored session. Only for persistence mappers. */
  static rehydrate(props: UserSessionProps): UserSession {
    return new UserSession({ ...props });
  }

  /** The same session with a new refresh token: extends it and marks it used. */
  renew(
    refreshTokenHash: string,
    expiresAt: Date,
    now: Date = new Date(),
  ): Result<UserSession, DomainError> {
    if (!UserSession.SHA256_HEX_PATTERN.test(refreshTokenHash)) {
      return Result.fail(UserSessionErrors.invalidRefreshTokenHash());
    }

    // An invalid date compares as false with any other, so it is rejected too.
    if (!(expiresAt.getTime() > now.getTime())) {
      return Result.fail(UserSessionErrors.expirationNotInFuture());
    }

    return Result.ok(
      new UserSession({
        ...this._props,
        refreshTokenHash,
        expiresAt,
        lastUsedAt: now,
      }),
    );
  }

  isExpired(now: Date = new Date()): boolean {
    return this._props.expiresAt.getTime() <= now.getTime();
  }

  get id(): string {
    return this._props.id;
  }

  get userId(): string {
    return this._props.userId;
  }

  get tokenVersion(): number {
    return this._props.tokenVersion;
  }

  get refreshTokenHash(): string {
    return this._props.refreshTokenHash;
  }

  get expiresAt(): Date {
    return new Date(this._props.expiresAt.getTime());
  }

  get createdAt(): Date {
    return new Date(this._props.createdAt.getTime());
  }

  get lastUsedAt(): Date {
    return new Date(this._props.lastUsedAt.getTime());
  }
}
