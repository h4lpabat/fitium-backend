import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { ZodValidationPipe } from 'nestjs-zod';
import { ApplicationError } from 'src/application/errors/application.error';
import { AuthErrorCode } from 'src/application/errors/error-codes';
import { RegisterAdminUseCase } from 'src/application/use-cases/auth/register-admin.use-case';
import { LoginUseCase } from 'src/application/use-cases/auth/login.use-case';
import { RefreshTokenUseCase } from 'src/application/use-cases/auth/refresh-token.use-case';
import { ChangePasswordUseCase } from 'src/application/use-cases/user/change-password.use-case';
import { TokenPayload } from 'src/domain/services/token.service';
import { CurrentUser } from '../decorators/current-user.decorator';
import { Public } from '../decorators/public.decorator';
import {
  ChangePasswordRequestDto,
  ChangePasswordSchema,
  LoginRequestDto,
  LoginSchema,
  RegisterAdminRequestDto,
  RegisterAdminSchema,
} from '../dtos/user/register-admin.request';
import {
  RefreshTokenRequestDto,
  RefreshTokenSchema,
} from '../dtos/user/refresh-token.request';
import { unwrap } from '../shared/unwrap';
import { ChangeUserStatusUseCase } from 'src/application/use-cases/user/change-user-status.use-case';
import { LogoutUseCase } from 'src/application/use-cases/auth/logout.use-case';

@Controller('auth')
export class UserController {
  constructor(
    private readonly _registerAdminUseCase: RegisterAdminUseCase,
    private readonly _loginUseCase: LoginUseCase,
    private readonly _logoutUseCase: LogoutUseCase,
    private readonly _refreshTokenUseCase: RefreshTokenUseCase,
    private readonly _changePasswordUseCase: ChangePasswordUseCase,
    private readonly _changeStatusUseCase: ChangeUserStatusUseCase,
  ) {}

  @Post('/register')
  @HttpCode(HttpStatus.CREATED)
  async register(
    @Body(new ZodValidationPipe(RegisterAdminSchema))
    request: RegisterAdminRequestDto,
  ) {
    return unwrap(await this._registerAdminUseCase.execute(request));
  }

  @Public()
  @Post('/login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body(new ZodValidationPipe(LoginSchema)) request: LoginRequestDto,
  ) {
    return unwrap(await this._loginUseCase.execute(request));
  }

  @Post('/logout')
  async logout(@CurrentUser('sub') id: string) {
    return unwrap(await this._logoutUseCase.execute(id));
  }

  @Public()
  @Post('/refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Body(new ZodValidationPipe(RefreshTokenSchema))
    request: RefreshTokenRequestDto,
  ) {
    return unwrap(await this._refreshTokenUseCase.execute(request));
  }

  @Patch('/change-password/:id')
  async changePassword(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(ChangePasswordSchema))
    request: ChangePasswordRequestDto,
    @CurrentUser() currentUser: TokenPayload,
  ) {
    if (currentUser.sub !== id) {
      throw ApplicationError.forbidden(
        'No puedes cambiar la contraseña de otro usuario',
        AuthErrorCode.FORBIDDEN,
      );
    }

    return unwrap(await this._changePasswordUseCase.execute(id, request));
  }

  @Patch('/change-status/:id')
  async changeStatus(@Param('id') id: string) {
    return unwrap(await this._changeStatusUseCase.execute(id));
  }
}
