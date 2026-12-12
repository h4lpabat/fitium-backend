import {
  DashboardMembershipsSchema,
  DashboardRangeSchema,
  DashboardSeriesSchema,
  DashboardStockSchema,
  DashboardTopProductsSchema,
} from './dashboard.request';

describe('Dashboard query DTOs', () => {
  it('summary/categorías/pagos: sin fechas no impone defaults (los resuelve el caso de uso)', () => {
    expect(DashboardRangeSchema.parse({})).toEqual({});
  });

  it('series: granularidad day por defecto', () => {
    expect(DashboardSeriesSchema.parse({})).toEqual({ granularity: 'day' });
    expect(
      DashboardSeriesSchema.parse({ granularity: 'month' }).granularity,
    ).toBe('month');
  });

  it('top-products: límite 10 por defecto y coerción desde texto', () => {
    expect(DashboardTopProductsSchema.parse({})).toEqual({ limit: 10 });
    expect(DashboardTopProductsSchema.parse({ limit: '7' }).limit).toBe(7);
  });

  it('stock: umbral 5 y 20 filas por defecto, con coerción desde texto', () => {
    expect(DashboardStockSchema.parse({})).toEqual({
      threshold: 5,
      limit: 20,
    });
    expect(DashboardStockSchema.parse({ threshold: '3', limit: '50' })).toEqual(
      { threshold: 3, limit: 50 },
    );
  });

  it('membresías: 7 días por defecto', () => {
    expect(DashboardMembershipsSchema.parse({})).toEqual({
      expiringDays: 7,
    });
  });

  it('convierte YYYY-MM-DD a los límites del día de Bogotá', () => {
    const parsed = DashboardRangeSchema.parse({
      startDate: '2026-11-01',
      endDate: '2026-11-30',
    });

    expect(parsed).toEqual({
      startDate: new Date('2026-11-01T05:00:00.000Z'),
      endDate: new Date('2026-12-01T04:59:59.999Z'),
    });
  });

  it('rechaza parámetros desconocidos (no se ignoran en silencio)', () => {
    for (const schema of [
      DashboardRangeSchema,
      DashboardSeriesSchema,
      DashboardTopProductsSchema,
      DashboardStockSchema,
      DashboardMembershipsSchema,
    ]) {
      expect(schema.safeParse({ foo: 'bar' }).success).toBe(false);
    }
  });

  it('rechaza granularidad, fechas y rangos inválidos', () => {
    expect(
      DashboardSeriesSchema.safeParse({ granularity: 'year' }).success,
    ).toBe(false);
    expect(
      DashboardRangeSchema.safeParse({ startDate: 'no-fecha' }).success,
    ).toBe(false);
    expect(
      DashboardRangeSchema.safeParse({
        startDate: '2026-11-30',
        endDate: '2026-11-01',
      }).success,
    ).toBe(false);
  });

  it('rechaza límites y umbrales fuera de rango', () => {
    for (const limit of ['0', '51', '1.5', 'abc']) {
      expect(DashboardTopProductsSchema.safeParse({ limit }).success).toBe(
        false,
      );
    }
    for (const threshold of ['0', '10001', '1.5']) {
      expect(DashboardStockSchema.safeParse({ threshold }).success).toBe(false);
    }
    for (const expiringDays of ['0', '366', '1.5']) {
      expect(
        DashboardMembershipsSchema.safeParse({ expiringDays }).success,
      ).toBe(false);
    }
  });

  describe('range limits (D1)', () => {
    const issueMessages = (result: {
      success: boolean;
      error?: { issues: Array<{ message: string }> };
    }) => result.error?.issues.map((issue) => issue.message) ?? [];

    it('rejects a day series longer than 366 days with a Spanish message', () => {
      const result = DashboardSeriesSchema.safeParse({
        startDate: '2024-01-01',
        endDate: '2025-01-01',
        granularity: 'day',
      });

      expect(result.success).toBe(false);
      expect(issueMessages(result)).toContain(
        'El rango diario no puede superar 366 días',
      );
    });

    it('accepts a 366-day day series and a 5-year month series', () => {
      expect(
        DashboardSeriesSchema.safeParse({
          startDate: '2024-01-01',
          endDate: '2024-12-31',
        }).success,
      ).toBe(true);
      expect(
        DashboardSeriesSchema.safeParse({
          startDate: '2024-01-01',
          endDate: '2028-12-31',
          granularity: 'month',
        }).success,
      ).toBe(true);
    });

    it('rejects week/month series and plain ranges longer than 5 years', () => {
      for (const granularity of ['week', 'month']) {
        expect(
          DashboardSeriesSchema.safeParse({
            startDate: '2024-01-01',
            endDate: '2029-01-01',
            granularity,
          }).success,
        ).toBe(false);
      }
      for (const schema of [
        DashboardRangeSchema,
        DashboardTopProductsSchema,
        DashboardMembershipsSchema,
      ]) {
        const result = schema.safeParse({
          startDate: '2024-01-01',
          endDate: '2029-01-01',
        });
        expect(result.success).toBe(false);
        expect(issueMessages(result)).toContain(
          'El rango no puede superar 5 años',
        );
      }
    });

    it('rejects a single date outside the years 2000..2100', () => {
      for (const query of [
        { startDate: '1999-12-31' },
        { endDate: '2101-01-01' },
        { startDate: '0100-01-01', endDate: '9999-12-31' },
      ]) {
        const result = DashboardSeriesSchema.safeParse(query);
        expect(result.success).toBe(false);
        expect(issueMessages(result)).toContain(
          'Las fechas deben estar entre los años 2000 y 2100',
        );
      }
    });
  });
});
