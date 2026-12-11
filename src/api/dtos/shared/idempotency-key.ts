import { z } from 'zod';

/** Name of the optional request header that makes a POST idempotent. */
export const IDEMPOTENCY_KEY_HEADER = 'idempotency-key';

/**
 * `Idempotency-Key` header (optional). When present it must be a single UUID;
 * it is normalized to lower case so that `ABC...` and `abc...` are the same
 * key. A repeated header (express joins it with ", ") and the nil / max
 * UUIDs are rejected.
 */
const INVALID_KEY_MESSAGE =
  'El encabezado Idempotency-Key debe ser un UUID válido';

/**
 * Nil and max UUIDs are constants, not per-request keys: a client sending
 * one would get every later sale/payment replayed instead of created.
 */
const PLACEHOLDER_KEYS = new Set([
  '00000000-0000-0000-0000-000000000000',
  'ffffffff-ffff-ffff-ffff-ffffffffffff',
]);

export const IdempotencyKeyHeaderSchema = z
  .uuid({ message: INVALID_KEY_MESSAGE })
  .transform((key) => key.toLowerCase())
  .refine((key) => !PLACEHOLDER_KEYS.has(key), {
    message: INVALID_KEY_MESSAGE,
  })
  .optional();

export type IdempotencyKeyHeaderDto = z.infer<
  typeof IdempotencyKeyHeaderSchema
>;
