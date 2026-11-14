import { ApplicationError } from 'src/application/errors/application.error';
import { UserRepository } from 'src/domain/repositories/user.repository';
import { Result } from 'src/shared/result';
import {
  fromDomainError,
  fromRepositoryError,
} from 'src/application/errors/error.mapper';

export class ChangeUserStatusUseCase {
  constructor(private readonly userRepository: UserRepository) {}

  async execute(id: string): Promise<Result<void, ApplicationError>> {
    const userResult = await this.userRepository.findById(id);

    if (userResult.isFailure()) {
      return Result.fail(fromRepositoryError(userResult.getError()));
    }

    const user = userResult.getValue();

    if (user === null) {
      return Result.fail(
        ApplicationError.notFound('Usuario no encontrado', 'USER_NOT_FOUND'),
      );
    }

    let updatedUser = user;

    if (updatedUser.isActive) {
      const result = updatedUser.deactivate();

      if (result.isFailure()) {
        return Result.fail(fromDomainError(result.getError()));
      }

      updatedUser = result.getValue();
    } else {
      const result = updatedUser.activate();

      if (result.isFailure()) {
        return Result.fail(fromDomainError(result.getError()));
      }

      updatedUser = result.getValue();
    }

    const updated = await this.userRepository.updateStatus(updatedUser);

    if (updated.isFailure()) {
      return Result.fail(fromRepositoryError(updated.getError()));
    }

    return Result.ok(undefined);
  }
}
