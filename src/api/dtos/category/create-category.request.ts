import { z } from 'zod';
import {
  HAS_LETTER_PATTERN,
  PERSON_NAME_PATTERN,
  hasNoControlChars,
  hasNoInvisibleChars,
} from '../shared/validation.constants';

/**
 * Nombre de categoría: 3–50 caracteres, solo letras, espacios, guiones y
 * apóstrofes, con al menos una letra.
 */
const CategoryNameSchema = z
  .string({
    message: 'El nombre de la categoría debe ser una cadena de texto',
  })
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

export const CreateCategorySchema = z.object({
  name: CategoryNameSchema,
});

/**
 * El nombre es el único campo editable de una categoría, por eso sigue siendo
 * obligatorio en el PATCH.
 */
export const UpdateCategorySchema = z.object({
  name: CategoryNameSchema,
});

export type CreateCategoryRequestDto = z.infer<typeof CreateCategorySchema>;

export type UpdateCategoryRequestDto = z.infer<typeof UpdateCategorySchema>;
