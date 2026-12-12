import { PaymentMethodEnum } from 'src/domain/entities/sale.entity';
import { z } from 'zod';
import { PAYMENT_METHOD_NOT_ACCEPTED_MESSAGE } from 'src/domain/errors/payment.errors';
import { MAX_COP_AMOUNT } from '../shared/validation.constants';

/**
 * `POST /payments`: abono a una venta a plazos.
 *
 * El cliente NO envía la caja: el abono se registra en la caja abierta en ese
 * momento. Que el monto no supere el saldo pendiente lo valida el caso de uso
 * (con la venta bloqueada), no este esquema.
 */
export const CreatePaymentSchema = z.object({
  saleId: z.uuid({ message: 'El ID de la venta debe ser un UUID' }),
  amount: z
    .number({ message: 'El monto del abono debe ser un número' })
    .int('El monto del abono debe ser un número entero en pesos, sin centavos')
    .positive('El monto del abono debe ser mayor que cero')
    .max(
      MAX_COP_AMOUNT,
      `El monto del abono no puede superar ${MAX_COP_AMOUNT}`,
    ),
  method: z.enum([PaymentMethodEnum.CASH, PaymentMethodEnum.TRANSFER], {
    message: PAYMENT_METHOD_NOT_ACCEPTED_MESSAGE,
  }),
});

export type CreatePaymentRequestDto = z.infer<typeof CreatePaymentSchema>;
