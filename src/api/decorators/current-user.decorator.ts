import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { TokenPayload } from 'src/domain/services/token.service';

export const CurrentUser = createParamDecorator(
  (data: keyof TokenPayload | undefined, ctx: ExecutionContext) => {
    const request = ctx.switchToHttp().getRequest();
    const user = request.user as TokenPayload | undefined;

    if (!user) {
      return null;
    }

    return data ? user[data] : user;
  },
);
