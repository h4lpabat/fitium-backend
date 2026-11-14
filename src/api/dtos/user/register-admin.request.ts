import { z } from 'zod';

const NAME_REGEX = /^[A-Za-zÁÉÍÓÚáéíóúÑñÜü\s\-']+$/;
const SPECIAL_CHAR_REGEX = /[!@#$%^&*(),.?":{}|<>\-_=+\[\]\\\/`~;']/;

export const RegisterAdminSchema = z.object({
  name: z
    .string()
    .min(3, 'El nombre debe tener al menos 3 caracteres')
    .max(50, 'El nombre no puede superar los 50 caracteres')
    .regex(
      NAME_REGEX,
      'El nombre solo puede contener letras, espacios, guiones y apóstrofes',
    ),

  email: z
    .string()
    .email('El correo no tiene un formato válido')
    .max(50, 'El correo no puede superar los 50 caracteres'),

  password: z
    .string()
    .min(8, 'La contraseña debe tener al menos 8 caracteres')
    .max(128, 'La contraseña es demasiado larga')
    .regex(/[A-Z]/, 'La contraseña debe incluir al menos una letra mayúscula')
    .regex(/\d/, 'La contraseña debe incluir al menos un número')
    .regex(
      SPECIAL_CHAR_REGEX,
      'La contraseña debe incluir al menos un carácter especial (ej. @, #, $, etc.)',
    ),
});

export const LoginSchema = z.object({
  email: z
    .string()
    .email('El correo no tiene un formato válido')
    .max(50, 'El correo no puede superar los 50 caracteres'),
  password: z.string().min(1, 'La contraseña es requerida'),
});

export const ChangePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'La contraseña actual es requerida'),
    newPassword: z
      .string()
      .min(8, 'La contraseña debe tener al menos 8 caracteres')
      .max(128, 'La contraseña es demasiado larga')
      .regex(
        /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/,
        'La contraseña debe contener mayúsculas, minúsculas y números',
      ),
  })
  .refine((data) => data.currentPassword !== data.newPassword, {
    message: 'La nueva contraseña no puede ser igual a la actual',
    path: ['newPassword'],
  });

export type RegisterAdminRequestDto = z.infer<typeof RegisterAdminSchema>;
export type LoginRequestDto = z.infer<typeof LoginSchema>;
export type ChangePasswordRequestDto = z.infer<typeof ChangePasswordSchema>;
