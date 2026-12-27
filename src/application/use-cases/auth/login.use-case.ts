import { randomUUID } from 'node:crypto';
import { ApplicationError } from 'src/application/errors/application.error';
import { AuthErrorCode } from 'src/application/errors/error-codes';
import { UserMapper } from 'src/application/mappers/user.mapper';
import { UserSession } from 'src/domain/entities/user-session.entity';
import { UserRepository } from 'src/domain/repositories/user.repository';
import { UserSessionRepository } from 'src/domain/repositories/user-session.repository';
import { PasswordHasher } from 'src/domain/services/password-hasher.service';
import { Result } from 'src/shared/result';
import { LoginInput } from './dtos/login.input';
import { LoginOutput } from './dtos/login.output';
import { TokenService, TokenSubject } from 'src/domain/services/token.service';
import { hashRefreshToken } from './refresh-token-hash';
import {
  fromDomainError,
  fromRepositoryError,
} from 'src/application/errors/error.mapper';
import { AppLogger } from 'src/application/shared/app-logger';
import { loginFingerprint } from './login-fingerprint';
import { logSafely } from 'src/application/shared/log-safely';

/**
 * Motivo interno de un login fallido (`auth.login.failed`). La respuesta HTTP
 * sigue siendo genérica (401 INVALID_CREDENTIALS para unknown_user y
 * bad_credentials): el motivo solo queda en el log.
 */
type LoginFailureReason =
  'unknown_user' | 'bad_credentials' | 'inactive_user' | 'session_conflict';

/**
 * Login. Each login opens a session of its own (`UserSession`), so the same
 * user can be logged in on several devices at once:
 *   - It does not raise `tokenVersion`: that would log out every other device.
 *     Only a password change or reset and (de)activating the user raise it.
 *   - `UserSessionRepository.open` stores the session only if the user is still
 *     active and keeps the version read here. If a revocation commits in
 *     between, the answer is 401 AUTH_SESSION_REVOKED and no tokens are issued.
 *   - Simultaneous logins of the same user all succeed.
 *   - Beyond `MAX_SESSIONS_PER_USER`, opening a session closes the least
 *     recently used one: that device gets a 401 on its next request.
 */
export class LoginUseCase {
  private _dummyHash?: string;

  constructor(
    private readonly _userRepository: UserRepository,
    private readonly _sessionRepository: UserSessionRepository,
    private readonly _passwordHasher: PasswordHasher,
    private readonly _jwtService: TokenService,
    private readonly _logger: AppLogger,
    private readonly _fingerprintKey: string,
  ) {
    if (typeof _fingerprintKey !== 'string' || _fingerprintKey.length === 0) {
      throw new Error('LoginUseCase requiere una clave de huella no vacía');
    }
  }

  async execute(
    input: LoginInput,
  ): Promise<Result<LoginOutput, ApplicationError>> {
    const email = input.email?.trim().toLowerCase() ?? '';

    const userResult = await this._userRepository.findByEmail(email);
    if (userResult.isFailure()) {
      return Result.fail(fromRepositoryError(userResult.getError()));
    }

    const user = userResult.getValue();

    let passwordOk: boolean;
    try {
      const hashToCompare = user?.passwordHash ?? (await this.getDummyHash());
      passwordOk = await this._passwordHasher.compare(
        input.password,
        hashToCompare,
      );
    } catch (cause) {
      return Result.fail(
        ApplicationError.infrastructure(
          'No se pudo iniciar sesión en este momento',
          AuthErrorCode.PASSWORD_VERIFY_FAILED,
          cause,
        ),
      );
    }

    if (!user || !passwordOk) {
      this.logFailure(
        email,
        user ? 'bad_credentials' : 'unknown_user',
        user?.id ?? undefined,
      );
      return Result.fail(
        ApplicationError.unauthorized(
          'Credenciales inválidas',
          AuthErrorCode.INVALID_CREDENTIALS,
        ),
      );
    }

    if (!user.isActive) {
      this.logFailure(email, 'inactive_user', user.id ?? undefined);
      return Result.fail(
        ApplicationError.forbidden(
          'La cuenta está desactivada',
          AuthErrorCode.INACTIVE_ACCOUNT,
        ),
      );
    }

    const subject: TokenSubject = {
      sub: user.id as string,
      name: user.name,
      tokenVersion: user.tokenVersion,
      sessionId: randomUUID(),
    };

    let accessToken: string;
    let refreshToken: string;
    let refreshTokenExpiresAt: Date;

    try {
      accessToken = this._jwtService.generateAccessToken(subject);
      refreshToken = this._jwtService.generateRefreshToken(subject);

      const refreshPayload = this._jwtService.decode(refreshToken);
      if (!refreshPayload || typeof refreshPayload.exp !== 'number') {
        throw new Error('El token de refresco no contiene expiración');
      }

      refreshTokenExpiresAt = new Date(refreshPayload.exp * 1000);
    } catch (cause) {
      return Result.fail(
        ApplicationError.infrastructure(
          'No se pudo iniciar sesión en este momento',
          AuthErrorCode.TOKEN_GENERATION_FAILED,
          cause,
        ),
      );
    }

    // sha256 (no bcrypt): ver refresh-token-hash.ts.
    const sessionResult = UserSession.create({
      id: subject.sessionId,
      userId: subject.sub,
      tokenVersion: subject.tokenVersion,
      refreshTokenHash: hashRefreshToken(refreshToken),
      expiresAt: refreshTokenExpiresAt,
    });

    if (sessionResult.isFailure()) {
      return Result.fail(fromDomainError(sessionResult.getError()));
    }

    // `false`: the user was deactivated or its version changed since it was
    // read. The tokens signed above are discarded.
    const started = await this._sessionRepository.open(
      sessionResult.getValue(),
    );

    if (started.isFailure()) {
      return Result.fail(fromRepositoryError(started.getError()));
    }

    if (!started.getValue()) {
      this.logFailure(email, 'session_conflict', user.id ?? undefined);
      return Result.fail(
        ApplicationError.unauthorized(
          'La sesión cambió durante el inicio de sesión, inténtalo de nuevo',
          AuthErrorCode.SESSION_REVOKED,
        ),
      );
    }

    // Después de confirmar la sesión en BD: un login rechazado no llega aquí.
    logSafely(this._logger, 'info', 'auth.login.succeeded', () => ({
      userId: user.id,
      sessionId: subject.sessionId,
    }));

    return Result.ok(
      UserMapper.toLoginResponseDTO(user, accessToken, refreshToken),
    );
  }

  /**
   * `auth.login.failed` (warn). Nunca el correo ni la contraseña: el intento se
   * identifica con una huella HMAC del correo normalizado (ver
   * login-fingerprint.ts). `userId` solo cuando la cuenta existe (no en
   * unknown_user), para detectar ataques dirigidos a una cuenta concreta.
   */
  private logFailure(
    email: string,
    reason: LoginFailureReason,
    userId?: string,
  ): void {
    logSafely(this._logger, 'warn', 'auth.login.failed', () => ({
      reason,
      loginFingerprint: loginFingerprint(email, this._fingerprintKey),
      ...(userId !== undefined ? { userId } : {}),
    }));
  }

  private async getDummyHash(): Promise<string> {
    this._dummyHash ??= await this._passwordHasher.hash(
      'dummy-password-for-timing',
    );
    return this._dummyHash;
  }
}
