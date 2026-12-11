import { z } from 'zod';

/** Name of the optional request header that makes a POST idempotent. */
export const IDEMPOTENCY_KEY_HEADER = 'idempotency-key';

/**
 * `Idempotency-Key` header (optional). When present it must be a single UUID;
 * it is normalized to lower case so that `ABC...` and `abc...` are the same
 * key. A repeated header (express joins it with ", ") is rejected.
 */
export const IdempotencyKeyHeaderSchema = z
  .uuid({ message: 'El encabezado Idempotency-Key debe ser un UUID válido' })
  .transform((key) => key.toLowerCase())
  .optional();

export type IdempotencyKeyHeaderDto = z.infer<
  typeof IdempotencyKeyHeaderSchema
>;
