import { ApplicationError } from 'src/application/errors/application.error';
import { fromRepositoryError } from 'src/application/errors/error.mapper';
import { AuthErrorCode } from 'src/application/errors/error-codes';
import { UserMapper } from 'src/application/mappers/user.mapper';
import { User } from 'src/domain/entities/user.entity';
import { UserRepository } from 'src/domain/repositories/user.repository';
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

/**
 * Renueva la sesión con rotación de refresh token y detección de reutilización.
 *
 * Orden de comprobaciones:
 *   1. Firma, algoritmo (HS256), expiración, `typ === 'refresh'` y `jti`.
 *   2. El usuario existe y está activo.
 *   3. `payload.tokenVersion === user.tokenVersion` (no revocado). Si no
 *      coincide responde 401 AUTH_SESSION_REVOKED SIN revocar nada: es el caso
 *      de un dispositivo cuya sesión cerró un login posterior (política de una
 *      sola sesión activa, ver LoginUseCase) o un logout/cambio de contraseña.
 *      Este chequeo DEBE ir antes del de hash (paso 5): si no, el refresh del
 *      dispositivo anterior se tomaría como reutilización y cerraría también la
 *      sesión nueva.
 *   4. La sesión guardada no ha expirado (`hasValidRefreshToken`).
 *   5. sha256(token) coincide con `hashedRefreshToken`. Si NO coincide con la
 *      MISMA tokenVersion, el token ya fue rotado: se trata como reutilización
 *      (posible robo) y se revocan todas las sesiones del usuario (revocación
 *      condicionada a la versión leída).
 *
 * Requisito para el frontend: dos pestañas del MISMO dispositivo comparten el
 * refresh token y deben serializar la renovación (single-flight: una sola
 * petición de refresh en vuelo, el resto espera su resultado). Si ambas
 * renuevan con el mismo token, la segunda que llegue después de la rotación
 * presenta un token ya rotado y se revocan todas las sesiones.
 *   6. Rotación atómica (compare-and-swap) del hash en BD. Si otro refresh con
 *      el mismo token ganó la carrera, este responde 401 sin emitir tokens. No
 *      se revoca aquí: puede ser un doble envío legítimo del cliente; si el
 *      token perdedor se vuelve a presentar, el paso 5 lo detecta y revoca.
 *
 * Política de sesión: DESLIZANTE. Cada refresh exitoso extiende
 * `refreshTokenExpiresAt` a ahora + JWT_REFRESH_EXPIRES_IN (la `exp` del nuevo
 * refresh), de modo que una sesión activa no caduca a los N días del login.
 * PENDIENTE: no hay tope absoluto de vida de sesión; requeriría una columna
 * nueva (p. ej. `sessionStartedAt`) que no existe en el schema actual.
 */
export class RefreshTokenUseCase {
  constructor(
    private readonly _userRepository: UserRepository,
    private readonly _tokenService: TokenService,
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
      return Result.fail(
        ApplicationError.unauthorized(
          'La sesión no es válida',
          AuthErrorCode.USER_NOT_FOUND,
        ),
      );
    }

    if (!user.isActive) {
      return Result.fail(
        ApplicationError.forbidden(
          'La cuenta está desactivada',
          AuthErrorCode.INACTIVE_ACCOUNT,
        ),
      );
    }

    if (payload.tokenVersion !== user.tokenVersion) {
      return Result.fail(
        ApplicationError.unauthorized(
          'La sesión fue revocada',
          AuthErrorCode.SESSION_REVOKED,
        ),
      );
    }

    if (!user.hasValidRefreshToken()) {
      return Result.fail(
        ApplicationError.unauthorized(
          'La sesión ha expirado',
          AuthErrorCode.SESSION_EXPIRED,
        ),
      );
    }

    const storedHash = user.hashRefreshToken as string;

    if (!refreshTokenMatchesHash(presentedToken, storedHash)) {
      return Result.fail(await this.revokeOnReuse(user));
    }

    const subject: TokenSubject = {
      sub: user.id,
      name: user.name,
      tokenVersion: user.tokenVersion,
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
    const rotated = user.setRefreshToken(
      hashRefreshToken(newRefreshToken),
      newExpiresAt,
    );
    if (rotated.isFailure()) {
      return Result.fail(
        ApplicationError.internal(
          'No se pudo renovar la sesión',
          AuthErrorCode.TOKEN_GENERATION_FAILED,
          rotated.getError(),
        ),
      );
    }

    const rotatedUser = rotated.getValue();

    const casResult = await this._userRepository.rotateRefreshToken(
      user.id,
      user.tokenVersion,
      storedHash,
      rotatedUser.hashRefreshToken as string,
      rotatedUser.refreshTokenExpiresAt as Date,
    );

    if (casResult.isFailure()) {
      return Result.fail(fromRepositoryError(casResult.getError()));
    }

    if (!casResult.getValue()) {
      return Result.fail(
        ApplicationError.unauthorized(
          'El token de refresco ya fue utilizado',
          AuthErrorCode.REFRESH_TOKEN_REUSED,
        ),
      );
    }

    try {
      return Result.ok(
        UserMapper.toLoginResponseDTO(
          rotatedUser,
          accessToken,
          newRefreshToken,
        ),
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
  }

  /**
   * Un refresh válido en firma y versión pero cuyo hash ya no es el vigente es
   * un token rotado que se está reutilizando: se revocan todas las sesiones
   * (incrementa tokenVersion y borra el hash) y se responde 401 siempre.
   */
  private async revokeOnReuse(user: User): Promise<ApplicationError> {
    const reused = ApplicationError.unauthorized(
      'El token de refresco ya fue utilizado',
      AuthErrorCode.REFRESH_TOKEN_REUSED,
    );

    // Comprobación de invariantes del dominio (límite de tokenVersion).
    const revoked = user.revokeTokens();
    if (revoked.isFailure()) {
      return ApplicationError.internal(
        'No se pudo revocar la sesión',
        AuthErrorCode.REFRESH_TOKEN_REUSED,
        revoked.getError(),
      );
    }

    // Condicionada a la versión leída: si entre la lectura y esta escritura un
    // login abrió una sesión nueva (tokenVersion + 1), esa sesión no pertenece
    // a la familia de tokens comprometida y no se cierra.
    const revokeResult = await this._userRepository.revokeAllSessions(
      user.id as string,
      user.tokenVersion,
    );
    if (revokeResult.isFailure()) {
      return fromRepositoryError(revokeResult.getError());
    }

    return reused;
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
