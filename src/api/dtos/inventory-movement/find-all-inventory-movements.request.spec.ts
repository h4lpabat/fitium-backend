import { FindAllInventoryMovementsSchema } from './find-all-inventory-movements.request';

const PRODUCT_ID = '11111111-1111-4111-8111-111111111111';

describe('FindAllInventoryMovementsSchema', () => {
  it('acepta sus filtros conocidos', () => {
    expect(
      FindAllInventoryMovementsSchema.safeParse({
        productId: PRODUCT_ID,
        type: 'IN',
        endDate: '2026-11-30',
      }).success,
    ).toBe(true);
  });

  it('parámetros desconocidos -> inválido (400); este listado no está paginado', () => {
    for (const query of [
      { movementType: 'IN' },
      { saleId: PRODUCT_ID },
      { page: '1' },
    ]) {
      expect(FindAllInventoryMovementsSchema.safeParse(query).success).toBe(
        false,
      );
    }
  });
});
