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
import { RequestPasswordResetUseCase } from 'src/application/use-cases/auth/request-password-reset.use-case';
import { ResetPasswordUseCase } from 'src/application/use-cases/auth/reset-password.use-case';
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
  ForgotPasswordRequestDto,
  ForgotPasswordSchema,
  ResetPasswordRequestDto,
  ResetPasswordSchema,
} from '../dtos/user/password-reset.request';
import {
  RefreshTokenRequestDto,
  RefreshTokenSchema,
} from '../dtos/user/refresh-token.request';
import {
  ChangeUserStatusRequestDto,
  ChangeUserStatusSchema,
  UserIdParamSchema,
} from '../dtos/user/change-user-status.request';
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
    private readonly _requestPasswordResetUseCase: RequestPasswordResetUseCase,
    private readonly _resetPasswordUseCase: ResetPasswordUseCase,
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
  async logout(@CurrentUser() currentUser: TokenPayload) {
    // La versión del access token condiciona la revocación: un logout que
    // llega tarde no cierra la sesión abierta después en otro dispositivo.
    return unwrap(
      await this._logoutUseCase.execute(
        currentUser.sub,
        currentUser.tokenVersion,
      ),
    );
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

  @Public()
  @Post('/forgot-password')
  @HttpCode(HttpStatus.OK)
  async forgotPassword(
    @Body(new ZodValidationPipe(ForgotPasswordSchema))
    request: ForgotPasswordRequestDto,
  ) {
    return unwrap(await this._requestPasswordResetUseCase.execute(request));
  }

  @Public()
  @Post('/reset-password')
  @HttpCode(HttpStatus.OK)
  async resetPassword(
    @Body(new ZodValidationPipe(ResetPasswordSchema))
    request: ResetPasswordRequestDto,
  ) {
    return unwrap(await this._resetPasswordUseCase.execute(request));
  }

  @Patch('/change-password/:id')
  async changePassword(
    @Param('id', new ZodValidationPipe(UserIdParamSchema)) id: string,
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

  /**
   * Activa o desactiva un usuario con body explícito `{ isActive: boolean }`.
   * No hay roles (todos los usuarios son administradores): cualquier usuario
   * autenticado puede cambiar el estado de otro, pero no desactivarse a sí
   * mismo ni desactivar al último usuario activo. Desactivar cierra todas las
   * sesiones del usuario; activar no las restaura.
   */
  @Patch('/change-status/:id')
  @HttpCode(HttpStatus.OK)
  async changeStatus(
    @Param('id', new ZodValidationPipe(UserIdParamSchema)) id: string,
    @Body(new ZodValidationPipe(ChangeUserStatusSchema))
    request: ChangeUserStatusRequestDto,
    @CurrentUser('sub') actorUserId: string,
  ) {
    return unwrap(
      await this._changeStatusUseCase.execute({
        targetUserId: id,
        actorUserId,
        isActive: request.isActive,
      }),
    );
  }
}
