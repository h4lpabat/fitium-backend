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

    let hashRefreshToken: string;

    try {
      hashRefreshToken = await this._passwordHasher.hash(refreshToken);
    } catch (cause) {
      return Result.fail(
        ApplicationError.infrastructure(
          'No se pudo iniciar sesión en este momento',
          AuthErrorCode.TOKEN_GENERATION_FAILED,
          cause,
        ),
      );
    }

    let updateUser = user;

    const result = updateUser.setRefreshToken(
      hashRefreshToken,
      refreshTokenExpiresAt,
    );

    if (result.isFailure()) {
      return Result.fail(
        ApplicationError.validation(result.getError().message),
      );
    }

    updateUser = result.getValue();

    const saved = await this._userRepository.update(updateUser);

    if (saved.isFailure()) {
      return Result.fail(fromRepositoryError(saved.getError()));
    }

    return Result.ok(
      UserMapper.toLoginResponseDTO(
        saved.getValue(),
        accessToken,
        refreshToken,
      ),
    );
  }

  private async getDummyHash(): Promise<string> {
    this._dummyHash ??= await this._passwordHasher.hash(
      'dummy-password-for-timing',
    );
    return this._dummyHash;
  }
}
