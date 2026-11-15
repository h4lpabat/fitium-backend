import { bogotaToday, toDateOnlyString } from './bogota-date';

describe('bogotaToday', () => {
  it('antes de las 05:00Z sigue siendo el día anterior en Bogotá', () => {
    expect(bogotaToday(new Date('2026-11-14T04:59:59.999Z'))).toEqual(
      new Date('2026-11-13T00:00:00.000Z'),
    );
  });

  it('a las 05:00Z empieza el día en Bogotá', () => {
    expect(bogotaToday(new Date('2026-11-14T05:00:00.000Z'))).toEqual(
      new Date('2026-11-14T00:00:00.000Z'),
    );
  });

  it('cruza año y mes correctamente', () => {
    expect(bogotaToday(new Date('2027-01-01T03:00:00.000Z'))).toEqual(
      new Date('2026-12-31T00:00:00.000Z'),
    );
  });

  it('toDateOnlyString devuelve YYYY-MM-DD', () => {
    expect(toDateOnlyString(new Date('2026-03-05T00:00:00.000Z'))).toBe(
      '2026-03-05',
    );
  });
});
