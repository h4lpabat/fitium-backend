import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { ZodValidationPipe } from 'nestjs-zod';
import {
  IDEMPOTENCY_KEY_HEADER,
  IdempotencyKeyHeaderSchema,
} from '../dtos/shared/idempotency-key';

const RawIdempotencyKey = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): unknown =>
    ctx.switchToHttp().getRequest<{ headers: Record<string, unknown> }>()
      .headers[IDEMPOTENCY_KEY_HEADER],
);

/**
 * Optional `Idempotency-Key` header, already validated (single UUID, else
 * 400) and normalized to lower case; `undefined` when the header is absent.
 */
export const IdempotencyKey = (): ParameterDecorator =>
  RawIdempotencyKey(new ZodValidationPipe(IdempotencyKeyHeaderSchema));
