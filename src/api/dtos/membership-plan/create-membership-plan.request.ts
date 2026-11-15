import { z } from 'zod';
import {
  HAS_LETTER_OR_DIGIT_PATTERN,
  PLAN_NAME_PATTERN,
  hasNoControlChars,
  hasNoInvisibleChars,
} from '../shared/validation.constants';

/** Coincide con `name VarChar(80)` del schema de Prisma. */
const MIN_NAME_LENGTH = 3;
const MAX_NAME_LENGTH = 80;

/** Regla de negocio actual para el precio (entero en COP, sin centavos). */
const MIN_PRICE = 3_000;
const MAX_PRICE = 1_500_000;

const MIN_DURATION_DAYS = 1;
const MAX_DURATION_DAYS = 365;
const MIN_DURATION_MONTHS = 1;
const MAX_DURATION_MONTHS = 12;

/** Nombre del plan: 3–80 caracteres y allowlist de símbolos habituales. */
export const PlanNameSchema = z
  .string({
    message: 'El nombre del plan debe ser una cadena de texto',
  })
  .trim()
  .min(
    MIN_NAME_LENGTH,
    `El nombre del plan debe tener al menos ${MIN_NAME_LENGTH} caracteres`,
  )
  .max(
    MAX_NAME_LENGTH,
    `El nombre del plan no puede superar los ${MAX_NAME_LENGTH} caracteres`,
  )
  .refine(hasNoControlChars, {
    message: 'El nombre del plan contiene caracteres de control no permitidos',
  })
  .refine(hasNoInvisibleChars, {
    message: 'El nombre del plan contiene caracteres invisibles no permitidos',
  })
  .regex(
    PLAN_NAME_PATTERN,
    'El nombre del plan contiene caracteres no permitidos',
  )
  .refine((value) => HAS_LETTER_OR_DIGIT_PATTERN.test(value), {
    message: 'El nombre del plan debe contener al menos una letra o un número',
  });

/** Precio entero en pesos colombianos, sin centavos. */
export const PlanPriceSchema = z
  .number({
    message: 'El precio debe ser un número entero en pesos, sin centavos',
  })
  .int('El precio debe ser un número entero en pesos, sin centavos')
  .min(MIN_PRICE, 'El precio mínimo es 3.000')
  .max(MAX_PRICE, 'El precio máximo es 1.500.000');

export const PlanDurationDaysSchema = z
  .number({
    message: 'La duración en días debe ser un número entero',
  })
  .int('La duración en días debe ser un número entero')
  .min(
    MIN_DURATION_DAYS,
    `La duración en días debe ser al menos ${MIN_DURATION_DAYS}`,
  )
  .max(
    MAX_DURATION_DAYS,
    `La duración en días no puede superar ${MAX_DURATION_DAYS}`,
  );

export const PlanDurationMonthsSchema = z
  .number({
    message: 'La duración en meses debe ser un número entero',
  })
  .int('La duración en meses debe ser un número entero')
  .min(
    MIN_DURATION_MONTHS,
    `La duración en meses debe ser al menos ${MIN_DURATION_MONTHS}`,
  )
  .max(
    MAX_DURATION_MONTHS,
    `La duración en meses no puede superar ${MAX_DURATION_MONTHS}`,
  );

/** El plan debe tener exactamente una duración: días XOR meses. */
function validateSingleDuration(data: {
  durationDays?: number;
  durationMonths?: number;
}): boolean {
  const hasDays = data.durationDays !== undefined;
  const hasMonths = data.durationMonths !== undefined;

  return hasDays !== hasMonths;
}

const DURATION_MESSAGE =
  'El plan debe tener una duración en días o en meses, no ambas';

export const CreateMembershipPlanSchema = z
  .object({
    name: PlanNameSchema,
    durationDays: PlanDurationDaysSchema.optional(),
    durationMonths: PlanDurationMonthsSchema.optional(),
    price: PlanPriceSchema,
  })
  .refine(validateSingleDuration, {
    message: DURATION_MESSAGE,
    path: ['durationDays'],
  });

export type CreateMembershipPlanRequestDto = z.infer<
  typeof CreateMembershipPlanSchema
>;
