/** Datos para anular una venta (`POST /sales/:id/cancel`). */
export interface CancelSaleInput {
  /** Motivo de la anulación; longitud y caracteres los valida el dominio. */
  reason: string;
}
