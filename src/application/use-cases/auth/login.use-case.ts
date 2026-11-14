import { ApplicationError } from 'src/application/errors/application.error';
import { AuthErrorCode } from 'src/application/errors/error-codes';
import { UserMapper } from 'src/application/mappers/user.mapper';
import { UserRepository } from 'src/domain/repositories/user.repository';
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

/**
 * Inicio de sesión con política de UNA sola sesión activa por usuario.
 *
 * Cada login exitoso abre una sesión nueva y cierra la anterior de forma
 * atómica (`UserRepository.startSession`): incrementa `tokenVersion` y guarda el
 * hash del nuevo refresh en un único UPDATE condicionado a la versión leída.
 * Consecuencias:
 *   - Los access tokens del dispositivo anterior quedan rechazados de inmediato
 *     por JwtAuthGuard (tokenVersion distinta).
 *   - Su refresh falla en RefreshTokenUseCase con 401 AUTH_SESSION_REVOKED en el
 *     chequeo de tokenVersion, que va ANTES del de hash: no se interpreta como
 *     reutilización y la sesión nueva no se revoca.
 *   - Dos logins concurrentes del mismo usuario leen la misma versión; solo uno
 *     gana el compare-and-swap. El perdedor responde 401 AUTH_SESSION_REVOKED
 *     sin devolver tokens (el cliente puede reintentar, lo que cerrará la sesión
 *     del ganador, como cualquier login posterior).
 *   - Una revocación (logout, cambio de contraseña, reutilización) concurrente
 *     con el login también hace perder el CAS: no se emiten tokens.
 */
export class LoginUseCase {
  private _dummyHash?: string;

  constructor(
    private readonly _userRepository: UserRepository,
    private readonly _passwordHasher: PasswordHasher,
    private readonly _jwtService: TokenService,
  ) {}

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
      return Result.fail(
        ApplicationError.unauthorized(
          'Credenciales inválidas',
          AuthErrorCode.INVALID_CREDENTIALS,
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

    // Política de UNA sola sesión activa: abrir sesión incrementa
    // `tokenVersion`, lo que invalida los tokens de la sesión anterior.
    // `revokeTokens` comprueba además el tope de tokenVersion (INT de PostgreSQL)
    // y devuelve el usuario con la versión con la que se firman los tokens.
    const nextVersionResult = user.revokeTokens();
    if (nextVersionResult.isFailure()) {
      return Result.fail(fromDomainError(nextVersionResult.getError()));
    }

    const nextVersionUser = nextVersionResult.getValue();

    const subject: TokenSubject = {
      sub: user.id as string,
      name: user.name,
      tokenVersion: nextVersionUser.tokenVersion,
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
    const sessionResult = nextVersionUser.setRefreshToken(
      hashRefreshToken(refreshToken),
      refreshTokenExpiresAt,
    );

    if (sessionResult.isFailure()) {
      return Result.fail(fromDomainError(sessionResult.getError()));
    }

    const sessionUser = sessionResult.getValue();

    // Compare-and-swap sobre la tokenVersion leída: incrementa la versión y
    // guarda el hash en una sola sentencia. Si otro login o una revocación
    // cambió la versión entre la lectura y la escritura, no se emiten tokens
    // (los firmados arriba se descartan sin salir del proceso).
    const started = await this._userRepository.startSession(
      user.id as string,
      user.tokenVersion,
      sessionUser.hashRefreshToken as string,
      sessionUser.refreshTokenExpiresAt as Date,
    );

    if (started.isFailure()) {
      return Result.fail(fromRepositoryError(started.getError()));
    }

    if (!started.getValue()) {
      return Result.fail(
        ApplicationError.unauthorized(
          'La sesión cambió durante el inicio de sesión, inténtalo de nuevo',
          AuthErrorCode.SESSION_REVOKED,
        ),
      );
    }

    return Result.ok(
      UserMapper.toLoginResponseDTO(sessionUser, accessToken, refreshToken),
    );
  }

  private async getDummyHash(): Promise<string> {
    this._dummyHash ??= await this._passwordHasher.hash(
      'dummy-password-for-timing',
    );
    return this._dummyHash;
  }
}
