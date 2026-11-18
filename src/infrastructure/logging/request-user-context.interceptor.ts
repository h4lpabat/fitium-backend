import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { TokenPayload } from 'src/domain/services/token.service';
import { setRequestUserId } from './request-context';

/**
 * Lleva el id del usuario autenticado al contexto de la petición. Los guards
 * se ejecutan antes que los interceptores, así que aquí `request.user` (el
 * `TokenPayload` que fija JwtAuthGuard) ya está disponible. Solo el `sub`:
 * nunca el nombre ni el token.
 */
@Injectable()
export class RequestUserContextInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() === 'http') {
      const request = context
        .switchToHttp()
        .getRequest<{ user?: Partial<TokenPayload> }>();
      const sub = request.user?.sub;
      if (typeof sub === 'string' && sub.length > 0) {
        setRequestUserId(sub);
      }
    }
    return next.handle();
  }
}
