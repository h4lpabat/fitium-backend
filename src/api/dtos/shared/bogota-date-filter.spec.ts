import { FindAllInventoryMovementsSchema } from '../inventory-movement/find-all-inventory-movements.request';
import { FindAllPaymentsSchema } from '../payment/find-all-payments.request';
import { FindAllSalesSchema } from '../sale/find-all-sales.request';

/**
 * Los listados filtran por `createdAt` con `gte startDate` y `lte endDate`
 * (columnas `TIMESTAMP(3)`, precisión de milisegundos). Un día `YYYY-MM-DD`
 * es un día de calendario de Bogotá (UTC-5).
 */
type DateFilterSchema = {
  safeParse: (input: unknown) => {
    success: boolean;
    data?: { startDate?: Date; endDate?: Date };
  };
};

const SCHEMAS: Array<[string, DateFilterSchema]> = [
  ['GET /payments', FindAllPaymentsSchema],
  ['GET /sales', FindAllSalesSchema],
  ['GET /inventory-movements', FindAllInventoryMovementsSchema],
];

function isInRange(
  instant: Date,
  range: { startDate?: Date; endDate?: Date },
): boolean {
  return (
    (range.startDate === undefined || instant >= range.startDate) &&
    (range.endDate === undefined || instant <= range.endDate)
  );
}

describe.each(SCHEMAS)(
  'filtro de fechas de %s (día de Bogotá)',
  (_, schema) => {
    function parse(query: Record<string, unknown>) {
      const result = schema.safeParse(query);
      expect(result.success).toBe(true);

      return result.data!;
    }

    it('YYYY-MM-DD va de 00:00 de Bogotá (05:00Z) a 23:59:59.999 de Bogotá', () => {
      expect(parse({ startDate: '2026-11-14', endDate: '2026-11-14' })).toEqual(
        expect.objectContaining({
          startDate: new Date('2026-11-14T05:00:00.000Z'),
          endDate: new Date('2026-11-15T04:59:59.999Z'),
        }),
      );
    });

    it('una venta a las 23:30 de Bogotá del 14 (04:30Z del 15) entra en el 14 y no en el 15', () => {
      const sale = new Date('2026-11-14T23:30:00-05:00');

      expect(
        isInRange(
          sale,
          parse({ startDate: '2026-11-14', endDate: '2026-11-14' }),
        ),
      ).toBe(true);
      expect(
        isInRange(
          sale,
          parse({ startDate: '2026-11-15', endDate: '2026-11-15' }),
        ),
      ).toBe(false);
    });

    it('una venta a las 00:30 de Bogotá del 15 (05:30Z) no entra en el 14', () => {
      const sale = new Date('2026-11-15T00:30:00-05:00');

      expect(isInRange(sale, parse({ endDate: '2026-11-14' }))).toBe(false);
      expect(isInRange(sale, parse({ startDate: '2026-11-15' }))).toBe(true);
    });

    it('un instante ISO con zona explícita se respeta tal cual', () => {
      expect(
        parse({
          startDate: '2026-11-14T10:00:00Z',
          endDate: '2026-11-14T18:30:00.250-05:00',
        }),
      ).toEqual(
        expect.objectContaining({
          startDate: new Date('2026-11-14T10:00:00.000Z'),
          endDate: new Date('2026-11-14T23:30:00.250Z'),
        }),
      );
    });

    it('el mismo día como inicio y fin es válido', () => {
      expect(
        schema.safeParse({ startDate: '2026-11-14', endDate: '2026-11-14' })
          .success,
      ).toBe(true);
    });

    it.each([
      ['fecha inexistente', { startDate: '2026-02-30' }],
      ['fecha inexistente (fin)', { endDate: '2026-04-31' }],
      ['instante con día inexistente', { startDate: '2026-02-30T10:00:00Z' }],
      [
        'sin zona horaria (dependería del servidor)',
        { startDate: '2026-11-14T00:00:00' },
      ],
      ['formato con barras', { endDate: '2026/11/14' }],
      ['texto', { startDate: 'no-fecha' }],
      ['vacío', { startDate: '' }],
      ['repetido en la query', { startDate: ['2026-11-01', '2026-11-02'] }],
      ['rango invertido', { startDate: '2026-11-30', endDate: '2026-11-01' }],
    ])('rechaza %s', (_label, query) => {
      expect(schema.safeParse(query).success).toBe(false);
    });

    it('sin fechas es válido y no fija límites', () => {
      const data = parse({});

      expect(data.startDate).toBeUndefined();
      expect(data.endDate).toBeUndefined();
    });
  },
);
