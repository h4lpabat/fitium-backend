import { Result } from 'src/shared/result';
import { ApplicationError } from 'src/application/errors/application.error';
import {
  fromDomainError,
  fromRepositoryError,
} from 'src/application/errors/error.mapper';
import { AuthErrorCode } from 'src/application/errors/error-codes';
import { RegisterAdminInput } from './dtos/register-admin.input';
import { RegisterAdminOutput } from './dtos/register-admin.output';
import { UserRepository } from 'src/domain/repositories/user.repository';
import { User } from 'src/domain/entities/user.entity';
import { UserMapper } from 'src/application/mappers/user.mapper';
import { PasswordHasher } from 'src/domain/services/password-hasher.service';
import { Password } from 'src/domain/value-objects/password.vo';

export class RegisterAdminUseCase {
  constructor(
    private readonly _userRepository: UserRepository,
    private readonly _passwordHasher: PasswordHasher,
  ) {}

  async execute(
    input: RegisterAdminInput,
  ): Promise<Result<RegisterAdminOutput, ApplicationError>> {
    const name = input.name?.trim().replace(/\s+/g, ' ') ?? '';
    const email = input.email?.trim().toLowerCase() ?? '';

    const profileResult = User.validateProfile({ name, email });
    if (profileResult.isFailure()) {
      return Result.fail(fromDomainError(profileResult.getError()));
    }

    const passwordResult = Password.create(input.password);
    if (passwordResult.isFailure()) {
      return Result.fail(fromDomainError(passwordResult.getError()));
    }

    const profile = profileResult.getValue();

    const existingResult = await this._userRepository.findByEmail(
      profile.email,
    );
    if (existingResult.isFailure()) {
      return Result.fail(fromRepositoryError(existingResult.getError()));
    }

    if (existingResult.getValue() !== null) {
      return Result.fail(
        ApplicationError.conflict(
          'El correo ya está registrado',
          AuthErrorCode.EMAIL_ALREADY_REGISTERED,
        ),
      );
    }

    let passwordHash: string;
    try {
      passwordHash = await this._passwordHasher.hash(
        passwordResult.getValue().getValue(),
      );
    } catch (cause) {
      return Result.fail(
        ApplicationError.infrastructure(
          'No se pudo registrar el usuario en este momento',
          AuthErrorCode.PASSWORD_HASH_FAILED,
          cause,
        ),
      );
    }

    const userResult = User.create({
      name: profile.name,
      email: profile.email,
      passwordHash,
    });

    if (userResult.isFailure()) {
      return Result.fail(fromDomainError(userResult.getError()));
    }

    const createdResult = await this._userRepository.create(
      userResult.getValue(),
    );

    if (createdResult.isFailure()) {
      const error = createdResult.getError();

      if (error.code === 'DUPLICATE') {
        return Result.fail(
          new ApplicationError(
            'El correo ya está registrado',
            'CONFLICT',
            AuthErrorCode.EMAIL_ALREADY_REGISTERED,
            { cause: error },
          ),
        );
      }

      return Result.fail(fromRepositoryError(error));
    }

    return Result.ok(UserMapper.toResponseDTO(createdResult.getValue()));
  }
}
