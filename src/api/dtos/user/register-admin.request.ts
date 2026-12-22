import { z } from 'zod';
import {
  MAX_PASSWORD_LENGTH,
  MAX_EMAIL_LENGTH,
  MIN_PASSWORD_LENGTH,
  EMAIL_PATTERN,
  HAS_LETTER_PATTERN,
  PASSWORD_DIGIT_PATTERN,
  PASSWORD_LOWERCASE_PATTERN,
  PASSWORD_SPECIAL_CHAR_PATTERN,
  PASSWORD_UPPERCASE_PATTERN,
  PERSON_NAME_PATTERN,
  hasNoControlChars,
  hasNoInvisibleChars,
} from '../shared/validation.constants';

/** Nombre del administrador: 3–50 letras, espacios, guiones y apóstrofes. */
const NameSchema = z
  .string({ message: 'El nombre debe ser una cadena de texto' })
  .trim()
  .min(3, 'El nombre debe tener al menos 3 caracteres')
  .max(50, 'El nombre no puede superar los 50 caracteres')
  .refine(hasNoControlChars, {
    message: 'El nombre contiene caracteres de control no permitidos',
  })
  .refine(hasNoInvisibleChars, {
    message: 'El nombre contiene caracteres invisibles no permitidos',
  })
  .regex(
    PERSON_NAME_PATTERN,
    'El nombre solo puede contener letras, espacios, guiones y apóstrofes',
  )
  .refine((value) => HAS_LETTER_PATTERN.test(value), {
    message: 'El nombre debe contener al menos una letra',
  });

export const EmailSchema = z
  .string({ message: 'El correo debe ser una cadena de texto' })
  .trim()
  .max(
    MAX_EMAIL_LENGTH,
    `El correo no puede superar los ${MAX_EMAIL_LENGTH} caracteres`,
  )
  .refine(hasNoControlChars, {
    message: 'El correo contiene caracteres de control no permitidos',
  })
  .refine(hasNoInvisibleChars, {
    message: 'El correo contiene caracteres invisibles no permitidos',
  })
  .regex(EMAIL_PATTERN, 'El correo no tiene un formato válido');

/** Contraseña fuerte: longitud, mayúscula, minúscula, número y símbolo. */
export const StrongPasswordSchema = z
  .string({ message: 'La contraseña debe ser una cadena de texto' })
  .min(
    MIN_PASSWORD_LENGTH,
    `La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres`,
  )
  .max(
    MAX_PASSWORD_LENGTH,
    `La contraseña no puede superar los ${MAX_PASSWORD_LENGTH} caracteres`,
  )
  .regex(
    PASSWORD_UPPERCASE_PATTERN,
    'La contraseña debe incluir al menos una letra mayúscula',
  )
  .regex(
    PASSWORD_LOWERCASE_PATTERN,
    'La contraseña debe incluir al menos una letra minúscula',
  )
  .regex(
    PASSWORD_DIGIT_PATTERN,
    'La contraseña debe incluir al menos un número',
  )
  .regex(
    PASSWORD_SPECIAL_CHAR_PATTERN,
    'La contraseña debe incluir al menos un carácter especial (ej. @, #, $, etc.)',
  )
  .regex(/^\S+$/, 'La contraseña no puede contener espacios');

export const RegisterAdminSchema = z.object({
  name: NameSchema,
  email: EmailSchema,
  password: StrongPasswordSchema,
});

export const LoginSchema = z.object({
  email: EmailSchema,
  password: z
    .string({ message: 'La contraseña debe ser una cadena de texto' })
    .min(1, 'La contraseña es requerida')
    .max(
      MAX_PASSWORD_LENGTH,
      `La contraseña no puede superar los ${MAX_PASSWORD_LENGTH} caracteres`,
    ),
});

export const ChangePasswordSchema = z
  .object({
    currentPassword: z
      .string({ message: 'La contraseña actual debe ser una cadena de texto' })
      .min(1, 'La contraseña actual es requerida'),
    newPassword: StrongPasswordSchema,
  })
  .refine((data) => data.currentPassword !== data.newPassword, {
    message: 'La nueva contraseña no puede ser igual a la actual',
    path: ['newPassword'],
  });

export type RegisterAdminRequestDto = z.infer<typeof RegisterAdminSchema>;

export type LoginRequestDto = z.infer<typeof LoginSchema>;

export type ChangePasswordRequestDto = z.infer<typeof ChangePasswordSchema>;
