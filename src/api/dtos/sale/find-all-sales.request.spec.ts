import { FindAllSalesSchema } from './find-all-sales.request';

const CASH_ID = '55555555-5555-4555-8555-555555555555';
const CUSTOMER_ID = '66666666-6666-4666-8666-666666666666';

describe('FindAllSalesSchema', () => {
  it('acepta filtros válidos y convierte fechas YYYY-MM-DD a límites del día de Bogotá', () => {
    const parsed = FindAllSalesSchema.parse({
      cashRegisterId: CASH_ID,
      customerId: CUSTOMER_ID,
      status: 'PENDING',
      paymentType: 'INSTALLMENTS',
      startDate: '2026-11-01',
      endDate: '2026-11-30',
    });

    expect(parsed).toEqual({
      cashRegisterId: CASH_ID,
      customerId: CUSTOMER_ID,
      status: 'PENDING',
      paymentType: 'INSTALLMENTS',
      startDate: new Date('2026-11-01T05:00:00.000Z'),
      endDate: new Date('2026-12-01T04:59:59.999Z'),
    });
  });

  it('sin filtros es válido', () => {
    expect(FindAllSalesSchema.safeParse({}).success).toBe(true);
  });

  it('rechaza UUID, estado, tipo o rango inválidos', () => {
    for (const query of [
      { customerId: 'x' },
      { cashRegisterId: 'x' },
      { status: 'PAGADA' },
      { paymentType: 'CREDIT' },
      { startDate: 'no-fecha' },
      { startDate: '2026-11-30', endDate: '2026-11-01' },
    ]) {
      expect(FindAllSalesSchema.safeParse(query).success).toBe(false);
    }
  });
});
