import { z } from 'zod';

/**
 * `POST /sales/:id/cancel`: anulación de una venta.
 *
 * Solo se exige que `reason` sea texto: longitud (3..255 tras recortar) y
 * caracteres permitidos los valida el dominio (`Sale.cancel`), que responde
 * con `SALE_INVALID_CANCELLATION_REASON`. Quién anula sale del JWT, nunca del
 * body; por eso el objeto es estricto (un `cancelledById` en el body se
 * rechaza en lugar de ignorarse en silencio).
 */
export const CancelSaleSchema = z.strictObject({
  reason: z.string({ message: 'El motivo de la anulación debe ser un texto' }),
});

export type CancelSaleRequestDto = z.infer<typeof CancelSaleSchema>;
