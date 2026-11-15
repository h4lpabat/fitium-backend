import { z } from 'zod';
import {
  EMAIL_PATTERN,
  HAS_LETTER_PATTERN,
  MAX_EMAIL_LENGTH,
  MAX_PHONE_LENGTH,
  PERSON_NAME_PATTERN,
  PHONE_PATTERN,
  hasNoControlChars,
  hasNoInvisibleChars,
} from '../shared/validation.constants';

/**
 * Nombre o apellido del cliente: 3–50 caracteres, solo letras, espacios,
 * guiones y apóstrofes, con al menos una letra.
 */
export function customerNameSchema(label: 'El nombre' | 'El apellido') {
  return z
    .string({ message: `${label} debe ser una cadena de texto` })
    .trim()
    .min(3, `${label} debe tener al menos 3 caracteres`)
    .max(50, `${label} no puede superar los 50 caracteres`)
    .refine(hasNoControlChars, {
      message: `${label} contiene caracteres de control no permitidos`,
    })
    .refine(hasNoInvisibleChars, {
      message: `${label} contiene caracteres invisibles no permitidos`,
    })
    .regex(
      PERSON_NAME_PATTERN,
      `${label} solo puede contener letras, espacios, guiones y apóstrofes`,
    )
    .refine((value) => HAS_LETTER_PATTERN.test(value), {
      message: `${label} debe contener al menos una letra`,
    });
}

/**
 * El correo es opcional para el cliente. La cadena vacía se acepta como
 * "sin correo" (el dominio la normaliza a `null`); si viene con contenido,
 * debe tener un formato válido.
 */
export const OptionalCustomerEmailSchema = z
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
  .optional()
  .refine(
    (value) => value === undefined || value === '' || EMAIL_PATTERN.test(value),
    { message: 'El correo no tiene un formato válido' },
  );

/**
 * Celular colombiano opcional. Acepta `+57` / `57` y separadores comunes;
 * la cadena vacía se interpreta como "sin teléfono".
 */
export const OptionalCustomerPhoneSchema = z
  .string({ message: 'El número de celular debe ser una cadena de texto' })
  .trim()
  .max(
    MAX_PHONE_LENGTH,
    `El número de celular no puede superar los ${MAX_PHONE_LENGTH} caracteres`,
  )
  .refine(hasNoControlChars, {
    message:
      'El número de celular contiene caracteres de control no permitidos',
  })
  .optional()
  .refine(
    (value) => value === undefined || value === '' || PHONE_PATTERN.test(value),
    {
      message:
        'El número de celular debe tener 10 dígitos, empezar por 3 y puede incluir el prefijo +57',
    },
  );

export const CreateCustomerSchema = z.object({
  firstName: customerNameSchema('El nombre'),
  lastName: customerNameSchema('El apellido'),
  email: OptionalCustomerEmailSchema,
  phone: OptionalCustomerPhoneSchema,
});

export type CreateCustomerRequestDto = z.infer<typeof CreateCustomerSchema>;
