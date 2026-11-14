import { z } from 'zod';

export const RefreshTokenSchema = z.object({
  refreshToken: z.string().min(1, 'El token de refresco es requerido'),
});

export type RefreshTokenRequestDto = z.infer<typeof RefreshTokenSchema>;
