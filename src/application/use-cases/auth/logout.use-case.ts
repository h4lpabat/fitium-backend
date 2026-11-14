import { ApplicationError } from 'src/application/errors/application.error';
import { fromRepositoryError } from 'src/application/errors/error.mapper';
import { UserRepository } from 'src/domain/repositories/user.repository';
import { Result } from 'src/shared/result';

export class LogoutUseCase {
  constructor(private readonly userRepository: UserRepository) {}

  async execute(id: string): Promise<Result<void, ApplicationError>> {
    const userResult = await this.userRepository.findById(id);

    if (userResult.isFailure()) {
      return Result.fail(
        ApplicationError.infrastructure(userResult.getError().message),
      );
    }

    const user = userResult.getValue();

    if (user === null) {
      return Result.fail(ApplicationError.notFound('El usuario no existe'));
    }

    const result = user.revokeTokens();

    if (result.isFailure()) {
      return Result.fail(
        ApplicationError.validation(result.getError().message),
      );
    }

    const saveResult = await this.userRepository.update(result.getValue());

    if (saveResult.isFailure()) {
      return Result.fail(fromRepositoryError(saveResult.getError()));
    }

    return Result.ok(undefined);
  }
}
