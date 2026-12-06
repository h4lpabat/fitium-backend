import { FindAllPaymentsSchema } from './find-all-payments.request';

const CASH_ID = '55555555-5555-4555-8555-555555555555';

describe('FindAllPaymentsSchema', () => {
  it('acepta sus filtros conocidos', () => {
    expect(
      FindAllPaymentsSchema.safeParse({
        cashRegisterId: CASH_ID,
        startDate: '2026-11-01',
      }).success,
    ).toBe(true);
  });

  it('parámetros desconocidos -> inválido (400); este listado no está paginado', () => {
    for (const query of [
      { method: 'CASH' },
      { customerId: CASH_ID },
      { page: '1' },
      { pageSize: '10' },
    ]) {
      expect(FindAllPaymentsSchema.safeParse(query).success).toBe(false);
    }
  });
});
