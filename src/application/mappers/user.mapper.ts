import { User } from 'src/domain/entities/user.entity';
import { RegisterAdminOutput } from '../use-cases/auth/dtos/register-admin.output';
import { LoginOutput } from '../use-cases/auth/dtos/login.output';
import { ApplicationError } from '../errors/application.error';
import { UserErrorCode } from '../errors/error-codes';

export class UserMapper {
  static toResponseDTO(user: User): RegisterAdminOutput {
    if (!user.isPersisted()) {
      throw ApplicationError.internal(
        'El usuario no está persistido',
        UserErrorCode.NOT_PERSISTED,
      );
    }

    return {
      id: user.id as string,
      name: user.name,
      email: user.email,
    };
  }

  static toLoginResponseDTO(
    user: User,
    accessToken: string,
    refreshToken: string,
  ): LoginOutput {
    if (!user.isPersisted()) {
      throw ApplicationError.internal(
        'El usuario no está persistido',
        UserErrorCode.NOT_PERSISTED,
      );
    }

    return {
      accessToken,
      refreshToken,
      user: {
        id: user.id as string,
        name: user.name,
      },
    };
  }
}
