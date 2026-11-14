import { ApplicationError } from 'src/application/errors/application.error';
import { fromRepositoryError } from 'src/application/errors/error.mapper';
import { AuthErrorCode } from 'src/application/errors/error-codes';
import { UserMapper } from 'src/application/mappers/user.mapper';
import { UserRepository } from 'src/domain/repositories/user.repository';
import { TokenPayload, TokenService } from 'src/domain/services/token.service';
import { Result } from 'src/shared/result';
import { LoginOutput } from './dtos/login.output';
import { RefreshTokenInput } from './dtos/refresh-token.input';

export class RefreshTokenUseCase {
  constructor(
    private readonly _userRepository: UserRepository,
    private readonly _tokenService: TokenService,
  ) {}

  async execute(
    input: RefreshTokenInput,
  ): Promise<Result<LoginOutput, ApplicationError>> {
    let payload: TokenPayload;

    try {
      payload = this._tokenService.verifyRefreshToken(input.refreshToken);
    } catch (cause) {
      return Result.fail(
        new ApplicationError(
          'Token de refresco inválido o expirado',
          'UNAUTHORIZED',
          AuthErrorCode.INVALID_REFRESH_TOKEN,
          { cause },
        ),
      );
    }

    const userResult = await this._userRepository.findById(payload.sub);
    if (userResult.isFailure()) {
      return Result.fail(fromRepositoryError(userResult.getError()));
    }

    const user = userResult.getValue();

    if (!user) {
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

    try {
      const subject = {
        sub: user.id as string,
        name: user.name,
        tokenVersion: user.tokenVersion,
      };

      return Result.ok(
        UserMapper.toLoginResponseDTO(
          user,
          this._tokenService.generateAccessToken(subject),
          this._tokenService.generateRefreshToken(subject),
        ),
      );
    } catch (cause) {
      return Result.fail(
        ApplicationError.infrastructure(
          'No se pudo renovar la sesión',
          AuthErrorCode.TOKEN_GENERATION_FAILED,
          cause,
        ),
      );
    }
  }
}
