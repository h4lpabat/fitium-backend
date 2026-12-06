import { toBusinessCalendarDate } from './business-calendar';

describe('toBusinessCalendarDate', () => {
  it('returns the previous calendar day before 05:00Z (Bogota evening)', () => {
    expect(
      toBusinessCalendarDate(new Date('2026-12-07T01:00:00.000Z')).toISOString(),
    ).toBe('2026-12-06T00:00:00.000Z');
  });

  it('returns the same calendar day from 05:00Z (Bogota midnight)', () => {
    expect(
      toBusinessCalendarDate(new Date('2026-12-07T05:00:00.000Z')).toISOString(),
    ).toBe('2026-12-07T00:00:00.000Z');
  });

  it('returns the previous day one millisecond before Bogota midnight', () => {
    expect(
      toBusinessCalendarDate(new Date('2026-12-07T04:59:59.999Z')).toISOString(),
    ).toBe('2026-12-06T00:00:00.000Z');
  });

  it('handles year boundaries', () => {
    expect(
      toBusinessCalendarDate(new Date('2027-01-01T03:00:00.000Z')).toISOString(),
    ).toBe('2026-12-31T00:00:00.000Z');
  });
});
