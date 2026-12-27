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
      page: 1,
      pageSize: 50,
    });
  });

  it('parámetros desconocidos -> inválido (400), no se ignoran en silencio', () => {
    // `type` es el nombre interno del filtro; el parámetro HTTP es `paymentType`.
    for (const query of [{ type: 'CASH' }, { from: '2026-11-01' }]) {
      expect(FindAllSalesSchema.safeParse(query).success).toBe(false);
    }
  });

  it('sin filtros es válido: página 1 de 50 por defecto', () => {
    expect(FindAllSalesSchema.parse({})).toEqual({ page: 1, pageSize: 50 });
  });

  it('paginación: convierte page y pageSize de la query (texto) a enteros', () => {
    expect(FindAllSalesSchema.parse({ page: '3', pageSize: '100' })).toEqual({
      page: 3,
      pageSize: 100,
    });
  });

  it('paginación: rechaza page < 1, no entera o no numérica, y pageSize fuera de 1..100', () => {
    for (const query of [
      { page: '0' },
      { page: '-1' },
      { page: '1.5' },
      { page: 'abc' },
      { page: '' },
      { pageSize: '0' },
      { pageSize: '101' },
      { pageSize: 'x' },
    ]) {
      expect(FindAllSalesSchema.safeParse(query).success).toBe(false);
    }
  });

  it('saleNumber: converts the query text to a positive integer', () => {
    expect(FindAllSalesSchema.parse({ saleNumber: '45' }).saleNumber).toBe(45);
    for (const saleNumber of ['', '0', '-1', '1.5', 'V-45', '1e3', '2147483648']) {
      expect(FindAllSalesSchema.safeParse({ saleNumber }).success).toBe(false);
    }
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
