import { z } from 'zod';
import { EmailSchema, StrongPasswordSchema } from './register-admin.request';

/** Generous upper bound: the use case checks the exact token format. */
const MAX_TOKEN_LENGTH = 200;

export const ForgotPasswordSchema = z.object({
  email: EmailSchema,
});

export const ResetPasswordSchema = z.object({
  token: z
    .string({ message: 'El enlace no es válido' })
    .min(1, 'El enlace no es válido')
    .max(MAX_TOKEN_LENGTH, 'El enlace no es válido'),
  newPassword: StrongPasswordSchema,
});

export type ForgotPasswordRequestDto = z.infer<typeof ForgotPasswordSchema>;

export type ResetPasswordRequestDto = z.infer<typeof ResetPasswordSchema>;
