import { z } from 'zod';

/**
 * `PATCH /customers/change-status/:id`. Body opcional:
 * - `{ "status": true | false }` fija ese estado (idempotente).
 * - Sin body (o `{}`) alterna el estado actual (compatibilidad).
 * Estricto y sin coerción: `"true"`, `1` o campos desconocidos responden 400.
 */
export const ChangeCustomerStatusSchema = z
  .strictObject({
    status: z
      .boolean({ message: 'El estado debe ser verdadero o falso' })
      .optional(),
  })
  .optional();

export type ChangeCustomerStatusRequestDto = z.infer<
  typeof ChangeCustomerStatusSchema
>;
