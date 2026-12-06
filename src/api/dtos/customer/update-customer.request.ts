import { z } from 'zod';
import {
  customerNameSchema,
  OptionalCustomerEmailSchema,
  OptionalCustomerPhoneSchema,
} from './create-customer.request';

/**
 * PATCH parcial: todos los campos son opcionales, pero se exige al menos uno
 * para evitar actualizaciones vacías (no-op) que igual consultan la BD.
 */
export const UpdateCustomerSchema = z
  .object({
    firstName: customerNameSchema('El nombre').optional(),
    lastName: customerNameSchema('El apellido').optional(),
    // `null` o `""` borran el dato; omitido = sin cambios.
    email: OptionalCustomerEmailSchema.nullable(),
    phone: OptionalCustomerPhoneSchema.nullable(),
  })
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message:
      'Debes enviar al menos uno de estos campos: firstName, lastName, email o phone',
  });

export type UpdateCustomerRequestDto = z.infer<typeof UpdateCustomerSchema>;
