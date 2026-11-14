import { ApplicationError } from 'src/application/errors/application.error';
import { fromRepositoryError } from 'src/application/errors/error.mapper';
import { AuthErrorCode } from 'src/application/errors/error-codes';
import { UserMapper } from 'src/application/mappers/user.mapper';
import { UserRepository } from 'src/domain/repositories/user.repository';
import { PasswordHasher } from 'src/domain/services/password-hasher.service';
import { Result } from 'src/shared/result';
import { LoginInput } from './dtos/login.input';
import { LoginOutput } from './dtos/login.output';
import { TokenService, TokenSubject } from 'src/domain/services/token.service';
import { hashRefreshToken } from './refresh-token-hash';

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

    const subject: TokenSubject = {
      sub: user.id as string,
      name: user.name,
      tokenVersion: user.tokenVersion,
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
    const sessionResult = user.setRefreshToken(
      hashRefreshToken(refreshToken),
      refreshTokenExpiresAt,
    );

    if (sessionResult.isFailure()) {
      return Result.fail(
        ApplicationError.validation(sessionResult.getError().message),
      );
    }

    const sessionUser = sessionResult.getValue();

    // Escritura parcial condicionada a la tokenVersion leída: no se usa
    // `update` completo para no deshacer una revocación concurrente.
    const saved = await this._userRepository.storeRefreshToken(
      user.id as string,
      user.tokenVersion,
      sessionUser.hashRefreshToken as string,
      sessionUser.refreshTokenExpiresAt as Date,
    );

    if (saved.isFailure()) {
      return Result.fail(fromRepositoryError(saved.getError()));
    }

    if (!saved.getValue()) {
      return Result.fail(
        ApplicationError.unauthorized(
          'La sesión fue revocada durante el inicio de sesión, inténtalo de nuevo',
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
