import { CancelSaleSchema } from './cancel-sale.request';

describe('CancelSaleSchema', () => {
  it('acepta un motivo de texto (las reglas de longitud son del dominio)', () => {
    expect(CancelSaleSchema.parse({ reason: 'Cliente desistió' })).toEqual({
      reason: 'Cliente desistió',
    });
    // Corto pero texto: lo rechaza el dominio con un código propio.
    expect(CancelSaleSchema.safeParse({ reason: 'ab' }).success).toBe(true);
  });

  it('rechaza motivo ausente, no texto o campos desconocidos', () => {
    for (const body of [
      {},
      { reason: 42 },
      { reason: null },
      { reason: 'Cliente desistió', cancelledById: 'x' },
    ]) {
      expect(CancelSaleSchema.safeParse(body).success).toBe(false);
    }
  });
});
