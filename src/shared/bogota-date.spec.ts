import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { bogotaDayRange, bogotaToday, toDateOnlyString } from './bogota-date';

/**
 * Evalúa las funciones en un proceso Node aparte con `TZ` fijado.
 *
 * Jest aísla `process.env`, así que cambiar `TZ` dentro de la prueba no afecta
 * a `Date`. Un proceso hijo sí lo respeta; también devuelve el desfase local
 * para comprobar que el cambio surtió efecto (si no, la prueba sería vacía).
 */
function evaluateInTimeZone(timeZone: string): {
  offsetMinutes: number;
  range: { start: string; endExclusive: string } | null;
  today: string;
} {
  const modulePath = join(__dirname, 'bogota-date.ts');
  const script = `
    const m = require(${JSON.stringify(modulePath)});
    const r = m.bogotaDayRange('2026-11-14');
    process.stdout.write(JSON.stringify({
      offsetMinutes: new Date('2026-11-14T12:00:00Z').getTimezoneOffset(),
      range: r && { start: r.start.toISOString(), endExclusive: r.endExclusive.toISOString() },
      today: m.bogotaToday(new Date('2026-11-15T04:30:00.000Z')).toISOString(),
    }));
  `;
  const output = execFileSync(
    process.execPath,
    ['-r', 'ts-node/register/transpile-only', '-e', script],
    { env: { ...process.env, TZ: timeZone }, encoding: 'utf8' },
  );

  return JSON.parse(output) as ReturnType<typeof evaluateInTimeZone>;
}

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

describe('bogotaDayRange', () => {
  it('un día YYYY-MM-DD de Bogotá va de 05:00Z a 05:00Z del día siguiente', () => {
    expect(bogotaDayRange('2026-11-14')).toEqual({
      start: new Date('2026-11-14T05:00:00.000Z'),
      endExclusive: new Date('2026-11-15T05:00:00.000Z'),
    });
  });

  it('cruza fin de mes y de año', () => {
    expect(bogotaDayRange('2026-12-31')).toEqual({
      start: new Date('2026-12-31T05:00:00.000Z'),
      endExclusive: new Date('2027-01-01T05:00:00.000Z'),
    });
  });

  it('acepta el 29 de febrero solo en año bisiesto', () => {
    expect(bogotaDayRange('2028-02-29')).not.toBeNull();
    expect(bogotaDayRange('2026-02-29')).toBeNull();
  });

  it('rechaza fechas de calendario inexistentes o con formato inválido', () => {
    for (const value of [
      '2026-02-30',
      '2026-13-01',
      '2026-00-10',
      '2026-04-31',
      '2026-11-1',
      '2026/11/14',
      '2026-11-14T00:00:00',
      '',
    ]) {
      expect(bogotaDayRange(value)).toBeNull();
    }
  });

  it('una venta a las 23:30 de Bogotá (04:30Z del día siguiente) cae en su día de Bogotá', () => {
    const instant = new Date('2026-11-14T23:30:00-05:00');
    const day14 = bogotaDayRange('2026-11-14')!;
    const day15 = bogotaDayRange('2026-11-15')!;

    expect(instant.toISOString()).toBe('2026-11-15T04:30:00.000Z');
    expect(instant >= day14.start && instant < day14.endExclusive).toBe(true);
    expect(instant >= day15.start && instant < day15.endExclusive).toBe(false);
  });

  it.each([
    ['Asia/Tokyo', -540],
    ['UTC', 0],
    ['America/Los_Angeles', 480],
  ])(
    'no depende de la zona horaria del servidor (TZ=%s)',
    (timeZone, expectedOffset) => {
      const result = evaluateInTimeZone(timeZone);

      expect(result.offsetMinutes).toBe(expectedOffset);
      expect(result.range).toEqual({
        start: '2026-11-14T05:00:00.000Z',
        endExclusive: '2026-11-15T05:00:00.000Z',
      });
      expect(result.today).toBe('2026-11-14T00:00:00.000Z');
    },
    30_000,
  );
});

// Cases ported from the former `toBusinessCalendarDate` helper (master), now
// unified into `bogotaToday`.
describe('bogotaToday (business calendar day used by the customer history)', () => {
  it('returns the previous calendar day before 05:00Z (Bogota evening)', () => {
    expect(
      bogotaToday(new Date('2026-12-07T01:00:00.000Z')).toISOString(),
    ).toBe('2026-12-06T00:00:00.000Z');
  });

  it('returns the same calendar day from 05:00Z (Bogota midnight)', () => {
    expect(
      bogotaToday(new Date('2026-12-07T05:00:00.000Z')).toISOString(),
    ).toBe('2026-12-07T00:00:00.000Z');
  });

  it('returns the previous day one millisecond before Bogota midnight', () => {
    expect(
      bogotaToday(new Date('2026-12-07T04:59:59.999Z')).toISOString(),
    ).toBe('2026-12-06T00:00:00.000Z');
  });

  it('handles year boundaries', () => {
    expect(
      bogotaToday(new Date('2027-01-01T03:00:00.000Z')).toISOString(),
    ).toBe('2026-12-31T00:00:00.000Z');
  });
});
