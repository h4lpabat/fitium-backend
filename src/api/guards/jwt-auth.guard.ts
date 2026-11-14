import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { ApplicationError } from 'src/application/errors/application.error';
import { fromRepositoryError } from 'src/application/errors/error.mapper';
import { AuthErrorCode } from 'src/application/errors/error-codes';
import {
  TOKEN_SERVICE,
  TokenPayload,
  TokenService,
} from 'src/domain/services/token.service';
import { PrismaUserRepository } from 'src/infrastructure/persistence/prisma/prisma-user.repository';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';

type AuthenticatedRequest = Request & { user?: TokenPayload };

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    @Inject(TOKEN_SERVICE) private readonly _tokenService: TokenService,
    private readonly _reflector: Reflector,
    private readonly _userRepository: PrismaUserRepository,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    // 1. Rutas marcadas con @Public() (método o controlador completo)
    const isPublic = this._reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    // 2. Extraer Bearer token
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = this.extractBearerToken(request);

    if (!token) {
      throw ApplicationError.unauthorized(
        'Token de acceso requerido',
        AuthErrorCode.MISSING_TOKEN,
      );
    }

    // 3. Verificar (firma, expiración y typ === 'access')
    let payload: TokenPayload;

    try {
      payload = this._tokenService.verify(token);
    } catch (error) {
      if (error instanceof Error && error.name === 'TokenExpiredError') {
        throw ApplicationError.unauthorized(
          'El token de acceso ha expirado',
          AuthErrorCode.TOKEN_EXPIRED,
        );
      }

      throw ApplicationError.unauthorized(
        'Token de acceso inválido',
        AuthErrorCode.INVALID_TOKEN,
      );
    }

    // 4. Validar que el usuario y la sesión sigan vigentes en cada petición.
    const userResult = await this._userRepository.findById(payload.sub);

    if (userResult.isFailure()) {
      throw fromRepositoryError(userResult.getError());
    }

    const user = userResult.getValue();

    if (!user) {
      throw ApplicationError.unauthorized(
        'La sesión no es válida',
        AuthErrorCode.USER_NOT_FOUND,
      );
    }

    if (!user.isActive) {
      throw ApplicationError.forbidden(
        'La cuenta está desactivada',
        AuthErrorCode.INACTIVE_ACCOUNT,
      );
    }

    if (payload.tokenVersion !== user.tokenVersion) {
      throw ApplicationError.unauthorized(
        'La sesión fue revocada',
        AuthErrorCode.INVALID_TOKEN,
      );
    }

    if (!user.hasValidRefreshToken()) {
      throw ApplicationError.unauthorized(
        'La sesión ha expirado',
        AuthErrorCode.TOKEN_EXPIRED,
      );
    }

    request.user = payload; // habilita @CurrentUser()
    return true;
  }

  private extractBearerToken(request: Request): string | null {
    const header = request.headers.authorization;

    if (!header) {
      return null;
    }

    const [scheme, token] = header.split(' ');

    if (scheme?.toLowerCase() !== 'bearer' || !token?.trim()) {
      return null;
    }

    return token.trim();
  }
}
