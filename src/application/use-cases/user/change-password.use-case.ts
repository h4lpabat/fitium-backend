import { Result } from 'src/shared/result';
import { ApplicationError } from 'src/application/errors/application.error';
import {
  fromDomainError,
  fromRepositoryError,
} from 'src/application/errors/error.mapper';
import { AuthErrorCode } from 'src/application/errors/error-codes';
import { UserRepository } from 'src/domain/repositories/user.repository';
import { PasswordHasher } from 'src/domain/services/password-hasher.service';
import { Password } from 'src/domain/value-objects/password.vo';

export interface ChangePasswordInput {
  currentPassword: string;
  newPassword: string;
}

export class ChangePasswordUseCase {
  constructor(
    private readonly _userRepository: UserRepository,
    private readonly _passwordHasher: PasswordHasher,
  ) {}

  async execute(
    id: string,
    input: ChangePasswordInput,
  ): Promise<Result<void, ApplicationError>> {
    const userResult = await this._userRepository.findById(id);

    if (userResult.isFailure()) {
      return Result.fail(fromRepositoryError(userResult.getError()));
    }

    const user = userResult.getValue();

    if (!user) {
      return Result.fail(
        ApplicationError.notFound(
          'El usuario no existe',
          AuthErrorCode.USER_NOT_FOUND,
        ),
      );
    }

    let matchPasswords = false;
    let equalPasswords = false;

    try {
      matchPasswords = await this._passwordHasher.compare(
        input.currentPassword,
        user.passwordHash,
      );

      equalPasswords =
        matchPasswords &&
        (await this._passwordHasher.compare(
          input.newPassword,
          user.passwordHash,
        ));
    } catch (cause) {
      return Result.fail(
        ApplicationError.infrastructure(
          'No se pudo verificar la contraseña',
          AuthErrorCode.PASSWORD_VERIFY_FAILED,
          cause,
        ),
      );
    }

    if (!matchPasswords) {
      return Result.fail(
        ApplicationError.unauthorized(
          'La contraseña actual es incorrecta',
          AuthErrorCode.INVALID_CURRENT_PASSWORD,
        ),
      );
    }

    if (equalPasswords) {
      return Result.fail(
        ApplicationError.validation(
          'La nueva contraseña no puede ser igual a la actual',
          AuthErrorCode.PASSWORD_REUSED,
        ),
      );
    }

    const passwordResult = Password.create(input.newPassword);
    if (passwordResult.isFailure()) {
      return Result.fail(fromDomainError(passwordResult.getError()));
    }

    let passwordHash: string;

    try {
      passwordHash = await this._passwordHasher.hash(
        passwordResult.getValue().getValue(),
      );
    } catch (cause) {
      return Result.fail(
        ApplicationError.infrastructure(
          'No se pudo actualizar la contraseña',
          AuthErrorCode.PASSWORD_HASH_FAILED,
          cause,
        ),
      );
    }

    const changeResult = user.changePasswordHash(passwordHash);
    if (changeResult.isFailure()) {
      return Result.fail(fromDomainError(changeResult.getError()));
    }

    const updateResult = await this._userRepository.update(
      changeResult.getValue(),
    );

    if (updateResult.isFailure()) {
      return Result.fail(fromRepositoryError(updateResult.getError()));
    }

    return Result.ok(undefined);
  }
}
