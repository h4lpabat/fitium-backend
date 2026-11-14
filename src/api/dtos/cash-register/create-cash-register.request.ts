import { z } from 'zod';

export const CreateCashRegisterSchema = z.object({
  initialAmount: z
    .number('El saldo inicial debe ser un número')
    .int('El saldo inicial debe ser un número entero en pesos, sin centavos')
    .positive('El saldo inicial debe ser mayor que cero')
    .max(99_999_999, 'El saldo inicial es demasiado alto'),
});

export const CloseCashRegisterSchema = z.object({
  countedAmount: z
    .number('El saldo contado debe ser un número')
    .int('El saldo contado debe ser un número entero en pesos, sin centavos')
    // 0 es un arqueo válido (cajón vacío): debe poder registrarse el faltante.
    .nonnegative('El saldo contado no puede ser negativo')
    .max(99_999_999, 'El saldo contado es demasiado alto'),
});

export type CreateCashRegisterRequestDto = z.infer<
  typeof CreateCashRegisterSchema
>;

export type CloseCashRegisterRequestDto = z.infer<
  typeof CloseCashRegisterSchema
>;
