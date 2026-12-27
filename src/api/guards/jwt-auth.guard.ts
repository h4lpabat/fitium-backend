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
import { AppLogger } from 'src/application/shared/app-logger';
import {
  TOKEN_SERVICE,
  TokenPayload,
  TokenService,
} from 'src/domain/services/token.service';
import { PrismaUserRepository } from 'src/infrastructure/persistence/prisma/prisma-user.repository';
import { PrismaUserSessionRepository } from 'src/infrastructure/persistence/prisma/prisma-user-session.repository';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { logSafely } from 'src/application/shared/log-safely';

type AuthenticatedRequest = Request & { user?: TokenPayload };

type AccessRejectionReason =
  'user_not_found' | 'inactive_user' | 'session_revoked';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    @Inject(TOKEN_SERVICE) private readonly _tokenService: TokenService,
    private readonly _reflector: Reflector,
    private readonly _userRepository: PrismaUserRepository,
    private readonly _sessionRepository: PrismaUserSessionRepository,
    private readonly _logger: AppLogger,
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

    // 3. Verificar (firma, expiración, typ === 'access' y sessionId)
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
      this.logRejected(payload.sub, 'user_not_found');
      throw ApplicationError.unauthorized(
        'La sesión no es válida',
        AuthErrorCode.USER_NOT_FOUND,
      );
    }

    if (!user.isActive) {
      this.logRejected(payload.sub, 'inactive_user');
      throw ApplicationError.forbidden(
        'La cuenta está desactivada',
        AuthErrorCode.INACTIVE_ACCOUNT,
      );
    }

    if (payload.tokenVersion !== user.tokenVersion) {
      throw this.sessionRevoked(payload.sub);
    }

    // 5. The session of this device must still be open: a logout, an eviction
    // or a detected reuse takes effect without waiting for the token to expire.
    const sessionResult = await this._sessionRepository.findByIdAndUserId(
      payload.sessionId,
      payload.sub,
    );

    if (sessionResult.isFailure()) {
      throw fromRepositoryError(sessionResult.getError());
    }

    const session = sessionResult.getValue();

    if (!session || session.tokenVersion !== user.tokenVersion) {
      throw this.sessionRevoked(payload.sub);
    }

    if (session.isExpired()) {
      throw ApplicationError.unauthorized(
        'La sesión ha expirado',
        AuthErrorCode.TOKEN_EXPIRED,
      );
    }

    request.user = payload; // habilita @CurrentUser()
    return true;
  }

  private sessionRevoked(userId: string): ApplicationError {
    this.logRejected(userId, 'session_revoked');
    return ApplicationError.unauthorized(
      'La sesión fue revocada',
      AuthErrorCode.INVALID_TOKEN,
    );
  }

  /**
   * `auth.access.rejected` (warn) SOLO para rechazos con relevancia de
   * seguridad de un access token con firma válida: sesión revocada o cerrada, usuario
   * desactivado o inexistente. No se registran tokens ausentes, mal formados o
   * caducados ni la sesión caducada (ruido: el 401 ya consta en el
   * log de acceso). El guard corre antes de fijar el userId en el contexto,
   * por eso va en `data` (el `sub` del token, nunca el token).
   */
  private logRejected(userId: string, reason: AccessRejectionReason): void {
    logSafely(this._logger, 'warn', 'auth.access.rejected', () => ({
      userId,
      reason,
    }));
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
