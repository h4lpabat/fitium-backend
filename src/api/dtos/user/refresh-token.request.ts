import { z } from 'zod';

/** Un JWT de refresco ronda los cientos de caracteres; el máximo evita abusos. */
const MAX_REFRESH_TOKEN_LENGTH = 4096;

export const RefreshTokenSchema = z.object({
  refreshToken: z
    .string({ message: 'El token de refresco debe ser una cadena de texto' })
    .trim()
    .min(1, 'El token de refresco es requerido')
    .max(
      MAX_REFRESH_TOKEN_LENGTH,
      `El token de refresco no puede superar los ${MAX_REFRESH_TOKEN_LENGTH} caracteres`,
    ),
});

export type RefreshTokenRequestDto = z.infer<typeof RefreshTokenSchema>;
