import { ApplicationError } from 'src/application/errors/application.error';
import { fromRepositoryError } from 'src/application/errors/error.mapper';
import { AuthErrorCode } from 'src/application/errors/error-codes';
import { AppLogger } from 'src/application/shared/app-logger';
import { UserMapper } from 'src/application/mappers/user.mapper';
import { UserSession } from 'src/domain/entities/user-session.entity';
import { UserRepository } from 'src/domain/repositories/user.repository';
import { UserSessionRepository } from 'src/domain/repositories/user-session.repository';
import {
  TokenPayload,
  TokenService,
  TokenSubject,
} from 'src/domain/services/token.service';
import { Result } from 'src/shared/result';
import { LoginOutput } from './dtos/login.output';
import { RefreshTokenInput } from './dtos/refresh-token.input';
import {
  hashRefreshToken,
  refreshTokenMatchesHash,
} from './refresh-token-hash';
import { logSafely } from 'src/application/shared/log-safely';

/** Motivo de `auth.refresh.rejected` (solo en el log, no en la respuesta). */
type RefreshRejectionReason =
  | 'user_not_found'
  | 'inactive_user'
  | 'session_revoked'
  | 'session_expired'
  | 'concurrent_rotation';

/**
 * Renews the session of ONE device, rotating its refresh token and detecting
 * reuse. The user's other sessions are never affected.
 *
 * Order of the checks:
 *   1. Signature, algorithm (HS256), expiration, `typ === 'refresh'`, `jti` and
 *      `sessionId`. Tokens issued before sessions were per device have no
 *      `sessionId`: 401, and the user logs in again once.
 *   2. The user exists and is active.
 *   3. `payload.tokenVersion === user.tokenVersion`, and the session exists,
 *      belongs to the user and has that version. Otherwise 401
 *      AUTH_SESSION_REVOKED: logout, eviction by a newer login, password change.
 *   4. The stored session has not expired.
 *   5. sha256(token) is the stored hash. If it is NOT, the token was already
 *      rotated: it is treated as reuse (possible theft) and that session is
 *      closed.
 *   6. Atomic rotation (compare-and-swap) in the database. If another refresh
 *      with the same token won the race, this one answers 401 without issuing
 *      tokens. Nothing is closed here: it may be a legitimate double submit; if
 *      the losing token is presented again, step 5 detects it.
 *
 * Requirement for the frontend: two tabs of the SAME device share the refresh
 * token and must serialize the renewal (single-flight: one refresh request in
 * flight, the rest wait for its result). If both renew with the same token, the
 * one that arrives after the rotation closes the session of that device.
 *
 * The session is SLIDING: each successful refresh extends it to now +
 * JWT_REFRESH_EXPIRES_IN (the `exp` of the new refresh), so an active session
 * does not expire N days after the login.
 * PENDING: there is no absolute limit to the life of a session. It could be
 * measured from `UserSession.createdAt`.
 */
export class RefreshTokenUseCase {
  constructor(
    private readonly _userRepository: UserRepository,
    private readonly _sessionRepository: UserSessionRepository,
    private readonly _tokenService: TokenService,
    private readonly _logger: AppLogger,
  ) {}

  async execute(
    input: RefreshTokenInput,
  ): Promise<Result<LoginOutput, ApplicationError>> {
    const presentedToken = input.refreshToken;
    let payload: TokenPayload;

    try {
      payload = this._tokenService.verifyRefreshToken(presentedToken);
    } catch (cause) {
      return Result.fail(this.invalidRefreshToken(cause));
    }

    const userResult = await this._userRepository.findById(payload.sub);
    if (userResult.isFailure()) {
      return Result.fail(fromRepositoryError(userResult.getError()));
    }

    const user = userResult.getValue();

    if (!user || user.id === null) {
      this.logRejected(payload.sub, 'user_not_found');
      return Result.fail(
        ApplicationError.unauthorized(
          'La sesión no es válida',
          AuthErrorCode.USER_NOT_FOUND,
        ),
      );
    }

    if (!user.isActive) {
      this.logRejected(user.id, 'inactive_user');
      return Result.fail(
        ApplicationError.forbidden(
          'La cuenta está desactivada',
          AuthErrorCode.INACTIVE_ACCOUNT,
        ),
      );
    }

    if (payload.tokenVersion !== user.tokenVersion) {
      return Result.fail(this.sessionRevoked(user.id));
    }

    const sessionResult = await this._sessionRepository.findByIdAndUserId(
      payload.sessionId,
      user.id,
    );
    if (sessionResult.isFailure()) {
      return Result.fail(fromRepositoryError(sessionResult.getError()));
    }

    const session = sessionResult.getValue();

    if (!session || session.tokenVersion !== user.tokenVersion) {
      return Result.fail(this.sessionRevoked(user.id));
    }

    if (session.isExpired()) {
      this.logRejected(user.id, 'session_expired');
      return Result.fail(
        ApplicationError.unauthorized(
          'La sesión ha expirado',
          AuthErrorCode.SESSION_EXPIRED,
        ),
      );
    }

    if (!refreshTokenMatchesHash(presentedToken, session.refreshTokenHash)) {
      return Result.fail(await this.closeOnReuse(session));
    }

    const subject: TokenSubject = {
      sub: user.id,
      name: user.name,
      tokenVersion: user.tokenVersion,
      sessionId: session.id,
    };

    let accessToken: string;
    let newRefreshToken: string;
    let newExpiresAt: Date;

    try {
      accessToken = this._tokenService.generateAccessToken(subject);
      newRefreshToken = this._tokenService.generateRefreshToken(subject);

      const newPayload = this._tokenService.decode(newRefreshToken);
      if (!newPayload || typeof newPayload.exp !== 'number') {
        throw new Error('El token de refresco no contiene expiración');
      }

      newExpiresAt = new Date(newPayload.exp * 1000);
    } catch (cause) {
      return Result.fail(
        ApplicationError.infrastructure(
          'No se pudo renovar la sesión',
          AuthErrorCode.TOKEN_GENERATION_FAILED,
          cause,
        ),
      );
    }

    // Valida el nuevo hash/expiración con las reglas del dominio.
    const renewed = session.renew(
      hashRefreshToken(newRefreshToken),
      newExpiresAt,
    );
    if (renewed.isFailure()) {
      return Result.fail(
        ApplicationError.internal(
          'No se pudo renovar la sesión',
          AuthErrorCode.TOKEN_GENERATION_FAILED,
          renewed.getError(),
        ),
      );
    }

    const casResult = await this._sessionRepository.rotate(
      renewed.getValue(),
      session.refreshTokenHash,
    );

    if (casResult.isFailure()) {
      return Result.fail(fromRepositoryError(casResult.getError()));
    }

    if (!casResult.getValue()) {
      this.logRejected(user.id, 'concurrent_rotation');
      return Result.fail(
        ApplicationError.unauthorized(
          'El token de refresco ya fue utilizado',
          AuthErrorCode.REFRESH_TOKEN_REUSED,
        ),
      );
    }

    let output: LoginOutput;
    try {
      output = UserMapper.toLoginResponseDTO(
        user,
        accessToken,
        newRefreshToken,
      );
    } catch (cause) {
      return Result.fail(
        ApplicationError.internal(
          'No se pudo renovar la sesión',
          AuthErrorCode.TOKEN_GENERATION_FAILED,
          cause,
        ),
      );
    }

    // debug y no info: cada cliente activo renueva cada ~15 min (vida del
    // access token); a nivel info sería ruido. Los rechazos sí van a warn.
    logSafely(this._logger, 'debug', 'auth.refresh.succeeded', () => ({
      userId: user.id,
    }));
    return Result.ok(output);
  }

  /**
   * `auth.refresh.rejected` para rechazos de un refresh con firma válida. El
   * refresh es una ruta pública: el logger no tiene userId en el contexto, por
   * eso va en `data` (el `sub` del token). No se registran JWT mal
   * formados/caducados (ruido; el 401 ya consta en el log de acceso).
   *
   * Nivel: `session_revoked` va en info porque es un flujo normal (un logout,
   * un cambio de contraseña o el límite de sesiones por usuario cerró la sesión
   * y ese dispositivo intenta renovar); el resto, en warn (señales de
   * seguridad). `reuse_detected` tiene su propio evento en warn.
   */
  private logRejected(userId: string, reason: RefreshRejectionReason): void {
    const level = reason === 'session_revoked' ? 'info' : 'warn';
    logSafely(this._logger, level, 'auth.refresh.rejected', () => ({
      userId,
      reason,
    }));
  }

  /**
   * `auth.refresh.reuse_detected` (warn): an already rotated refresh was
   * presented (possible theft). It has its own event so that it can trigger an
   * alert. warn and not error: a client that does not serialize the renewal
   * (two tabs) also causes it, and `error` is reserved for system failures.
   * `sessionRevoked` tells whether this request closed the session (false if it
   * was already closed or closing it failed; then the error is attached).
   */
  private logReuse(
    session: UserSession,
    sessionRevoked: boolean,
    error?: unknown,
  ): void {
    logSafely(
      this._logger,
      'warn',
      'auth.refresh.reuse_detected',
      () => ({ userId: session.userId, sessionId: session.id, sessionRevoked }),
      error,
    );
  }

  /**
   * A refresh with a valid signature and a live session, but whose hash is no
   * longer the stored one, is a rotated token being reused. Only the session it
   * belongs to is closed; the other devices are not compromised.
   */
  private async closeOnReuse(session: UserSession): Promise<ApplicationError> {
    const closeResult = await this._sessionRepository.close(
      session.id,
      session.userId,
    );
    if (closeResult.isFailure()) {
      this.logReuse(session, false, closeResult.getError());
      return fromRepositoryError(closeResult.getError());
    }

    this.logReuse(session, closeResult.getValue());
    return ApplicationError.unauthorized(
      'El token de refresco ya fue utilizado',
      AuthErrorCode.REFRESH_TOKEN_REUSED,
    );
  }

  private sessionRevoked(userId: string): ApplicationError {
    this.logRejected(userId, 'session_revoked');
    return ApplicationError.unauthorized(
      'La sesión fue revocada',
      AuthErrorCode.SESSION_REVOKED,
    );
  }

  private invalidRefreshToken(cause: unknown): ApplicationError {
    return new ApplicationError(
      'Token de refresco inválido o expirado',
      'UNAUTHORIZED',
      AuthErrorCode.INVALID_REFRESH_TOKEN,
      { cause },
    );
  }
}
