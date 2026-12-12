import {
  bogotaLocalDateKey,
  bucketKeys,
  isDashboardRangeOrdered,
  previousDashboardRange,
  resolveDashboardRange,
} from './dashboard-period';

describe('dashboard-period', () => {
  it('bogotaLocalDateKey usa el día de calendario de Bogotá', () => {
    // 04:59:59.999Z del 30 es 23:59:59.999 del 29 en Bogotá.
    expect(bogotaLocalDateKey(new Date('2026-11-30T04:59:59.999Z'))).toBe(
      '2026-11-29',
    );
    // 05:00Z del 30 ya es el 30 en Bogotá.
    expect(bogotaLocalDateKey(new Date('2026-11-30T05:00:00.000Z'))).toBe(
      '2026-11-30',
    );
  });

  it('sin fechas usa los últimos 30 días de calendario de Bogotá', () => {
    const range = resolveDashboardRange();

    // El rango siempre dura 30 días completos y termina hoy.
    expect(range.end.getTime() - range.start.getTime() + 1).toBe(
      30 * 24 * 60 * 60 * 1000,
    );
    expect(isDashboardRangeOrdered(range)).toBe(true);
  });

  it('con solo endDate, el periodo por defecto termina en ese día (no hoy)', () => {
    const end = new Date('2026-12-01T04:59:59.999Z'); // 30 de noviembre en Bogotá
    const range = resolveDashboardRange(undefined, end);

    expect(range.end).toEqual(end);
    expect(range.start).toEqual(new Date('2026-11-01T05:00:00.000Z'));
  });

  it('con solo startDate, el fin es el último ms de hoy en Bogotá', () => {
    const start = new Date('2026-01-01T05:00:00.000Z');
    const range = resolveDashboardRange(start);

    expect(range.start).toEqual(start);
    expect(range.end.getTime()).toBeGreaterThan(start.getTime());
  });

  it('previousDashboardRange conserva la duración y termina 1 ms antes', () => {
    const range = {
      start: new Date('2026-11-01T05:00:00.000Z'),
      end: new Date('2026-12-01T04:59:59.999Z'),
    };

    const previous = previousDashboardRange(range);

    expect(previous.end).toEqual(new Date('2026-11-01T04:59:59.999Z'));
    expect(previous.start).toEqual(new Date('2026-10-02T05:00:00.000Z'));
    expect(previous.end.getTime() - previous.start.getTime() + 1).toBe(
      range.end.getTime() - range.start.getTime() + 1,
    );
  });

  it('isDashboardRangeOrdered rechaza fechas inválidas o invertidas', () => {
    expect(
      isDashboardRangeOrdered({
        start: new Date('2026-12-02T05:00:00.000Z'),
        end: new Date('2026-12-01T05:00:00.000Z'),
      }),
    ).toBe(false);
    expect(
      isDashboardRangeOrdered({
        start: new Date('no-es-fecha'),
        end: new Date('2026-12-01T05:00:00.000Z'),
      }),
    ).toBe(false);
    expect(
      isDashboardRangeOrdered({
        start: new Date('2026-12-01T05:00:00.000Z'),
        end: new Date('2026-12-01T05:00:00.000Z'),
      }),
    ).toBe(true);
  });

  describe('bucketKeys', () => {
    it('day: un bucket por cada día de calendario', () => {
      const keys = bucketKeys(
        {
          // 28, 29 y 30 de noviembre de 2026 en Bogotá.
          start: new Date('2026-11-28T05:00:00.000Z'),
          end: new Date('2026-12-01T04:59:59.999Z'),
        },
        'day',
      );

      expect(keys).toEqual(['2026-11-28', '2026-11-29', '2026-11-30']);
    });

    it('week: lunes de cada semana (incluye la semana parcial)', () => {
      const keys = bucketKeys(
        {
          // 4 de noviembre (miércoles) al 18 de noviembre de 2026.
          start: new Date('2026-11-04T05:00:00.000Z'),
          end: new Date('2026-11-18T04:59:59.999Z'),
        },
        'week',
      );

      expect(keys).toEqual(['2026-11-02', '2026-11-09', '2026-11-16']);
    });

    it('month: primer día de cada mes', () => {
      const keys = bucketKeys(
        {
          start: new Date('2026-11-15T05:00:00.000Z'),
          end: new Date('2027-01-10T04:59:59.999Z'),
        },
        'month',
      );

      expect(keys).toEqual(['2026-11-01', '2026-12-01', '2027-01-01']);
    });
  });
});
