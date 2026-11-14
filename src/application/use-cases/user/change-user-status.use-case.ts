import { ApplicationError } from 'src/application/errors/application.error';
import { UserRepository } from 'src/domain/repositories/user.repository';
import { Result } from 'src/shared/result';

export class ChangeUserStatusUseCase {
  constructor(private readonly userRepository: UserRepository) {}

  async execute(id: string): Promise<Result<void, ApplicationError>> {
    const userResult = await this.userRepository.findById(id);

    if (userResult.isFailure()) {
      return Result.fail(
        new ApplicationError(userResult.getError().message, 'CONFLICT'),
      );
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
        return Result.fail(
          ApplicationError.conflict(result.getError().message),
        );
      }

      updatedUser = result.getValue();
    } else {
      const result = updatedUser.activate();

      if (result.isFailure()) {
        return Result.fail(
          ApplicationError.conflict(result.getError().message),
        );
      }

      updatedUser = result.getValue();
    }

    const updated = await this.userRepository.updateStatus(updatedUser);

    if (updated.isFailure()) {
      return Result.fail(
        ApplicationError.infrastructure(updated.getError().message),
      );
    }

    return Result.ok(undefined);
  }
}
