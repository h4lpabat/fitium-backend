import { z } from 'zod';
import { MAX_COP_AMOUNT } from '../shared/validation.constants';

/**
 * Saldo en caja: entero en COP, sin centavos.
 *
 * `min(0)` permite abrir una caja vacía y registrar un arqueo con faltante
 * (cajón sin efectivo); coincide con `MIN_AMOUNT` del dominio.
 */
function cashAmountSchema(label: 'El saldo inicial' | 'El saldo contado') {
  return z
    .number({
      message: `${label} debe ser un número entero en pesos, sin centavos`,
    })
    .int(`${label} debe ser un número entero en pesos, sin centavos`)
    .min(0, `${label} no puede ser negativo`)
    .max(MAX_COP_AMOUNT, `${label} es demasiado alto`);
}

export const CreateCashRegisterSchema = z.object({
  initialAmount: cashAmountSchema('El saldo inicial'),
});

export const CloseCashRegisterSchema = z.object({
  // 0 es un arqueo válido (cajón vacío): debe poder registrarse el faltante.
  countedAmount: cashAmountSchema('El saldo contado'),
});

export type CreateCashRegisterRequestDto = z.infer<
  typeof CreateCashRegisterSchema
>;

export type CloseCashRegisterRequestDto = z.infer<
  typeof CloseCashRegisterSchema
>;
