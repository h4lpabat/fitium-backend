import { z } from 'zod';

/**
 * Estado pedido de forma explícita. Sin coerción: `"true"`, `1` o un body sin
 * `isActive` responden 400 (antes el endpoint alternaba el estado sin body).
 */
export const ChangeUserStatusSchema = z.object({
  isActive: z.boolean({
    message: 'isActive es obligatorio y debe ser booleano (true o false)',
  }),
});

export const UserIdParamSchema = z.uuid({
  message: 'El ID del usuario debe ser un UUID',
});

export type ChangeUserStatusRequestDto = z.infer<typeof ChangeUserStatusSchema>;
