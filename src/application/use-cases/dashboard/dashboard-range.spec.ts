import { DashboardErrorCode } from 'src/application/errors/dashboard-error-codes';
import { resolveRange } from './dashboard-range';

describe('resolveRange', () => {
  it('resolves an ordered range within limits', () => {
    const result = resolveRange(
      {
        startDate: new Date('2026-11-01T05:00:00.000Z'),
        endDate: new Date('2026-12-01T04:59:59.999Z'),
      },
      'day',
    );

    expect(result.isSuccess()).toBe(true);
  });

  it('rejects an inverted range with DASHBOARD_INVALID_RANGE', () => {
    const result = resolveRange({
      startDate: new Date('2026-12-01T05:00:00.000Z'),
      endDate: new Date('2026-11-01T04:59:59.999Z'),
    });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().code).toBe(DashboardErrorCode.INVALID_RANGE);
  });

  it('rejects a day series whose default end (today) makes it longer than 366 days', () => {
    // Only startDate: the end defaults to today, so the DTO could not see it.
    const result = resolveRange(
      { startDate: new Date('2020-01-01T05:00:00.000Z') },
      'day',
    );

    expect(result.isFailure()).toBe(true);
    expect(result.getError().kind).toBe('VALIDATION');
    expect(result.getError().code).toBe(DashboardErrorCode.RANGE_TOO_LONG);
    expect(result.getError().message).toBe(
      'El rango diario no puede superar 366 días',
    );
  });

  it('rejects ranges longer than 5 years when there is no day granularity', () => {
    const result = resolveRange({
      startDate: new Date('2001-01-01T05:00:00.000Z'),
      endDate: new Date('2010-01-01T04:59:59.999Z'),
    });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().code).toBe(DashboardErrorCode.RANGE_TOO_LONG);
    expect(result.getError().message).toBe('El rango no puede superar 5 años');
  });

  it('rejects dates outside the years 2000..2100', () => {
    const result = resolveRange({
      startDate: new Date('1900-01-01T05:00:00.000Z'),
      endDate: new Date('1900-01-02T04:59:59.999Z'),
    });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().code).toBe(DashboardErrorCode.DATE_OUT_OF_BOUNDS);
    expect(result.getError().message).toBe(
      'Las fechas deben estar entre los años 2000 y 2100',
    );
  });
});
