import { MembershipStatusEnum } from '../enums/membership-status.enum';
import { Membership } from './membership.entity';

function makeMembership(): Membership {
  return Membership.fromPersistence({
    id: '11111111-1111-4111-8111-111111111111',
    customerId: '22222222-2222-4222-8222-222222222222',
    planId: '33333333-3333-4333-8333-333333333333',
    saleId: '44444444-4444-4444-8444-444444444444',
    startDate: new Date('2026-10-15T00:00:00.000Z'),
    // Exclusiva: cubre hasta el 14 de noviembre inclusive.
    endDate: new Date('2026-11-15T00:00:00.000Z'),
    status: MembershipStatusEnum.ACTIVE,
    createdAt: new Date('2026-10-15T15:00:00.000Z'),
    updatedAt: new Date('2026-10-15T15:00:00.000Z'),
  });
}

describe('Membership: "hoy" por defecto es el día de Bogotá', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('a las 21:00 de Bogotá del 14 (02:00Z del 15) sigue vigente con 1 día', () => {
    jest.useFakeTimers({ now: new Date('2026-11-15T02:00:00.000Z') });
    const membership = makeMembership();

    expect(membership.isActive()).toBe(true);
    expect(membership.getRemainingDays()).toBe(1);
  });

  it('a las 00:00 de Bogotá del 15 (05:00Z) ya no está vigente', () => {
    jest.useFakeTimers({ now: new Date('2026-11-15T05:00:00.000Z') });
    const membership = makeMembership();

    expect(membership.isActive()).toBe(false);
    expect(membership.getRemainingDays()).toBe(0);
  });

  it('con una fecha de calendario explícita (00:00Z) se usa ese día', () => {
    const membership = makeMembership();

    expect(membership.isActive(new Date('2026-11-14T00:00:00.000Z'))).toBe(
      true,
    );
    expect(membership.isActive(new Date('2026-11-15T00:00:00.000Z'))).toBe(
      false,
    );
  });
});

describe('Membership.create: fin exclusivo con meses (regla de negocio M1)', () => {
  function create(start: string, durationMonths: number): Membership {
    const result = Membership.create({
      customerId: '22222222-2222-4222-8222-222222222222',
      planId: '33333333-3333-4333-8333-333333333333',
      saleId: '44444444-4444-4444-8444-444444444444',
      startDate: new Date(`${start}T00:00:00.000Z`),
      durationMonths,
    });
    if (result.isFailure()) {
      throw result.getError();
    }
    return result.getValue();
  }

  function endDateFor(start: string, durationMonths: number): string {
    return create(start, durationMonths).endDate.toISOString().slice(0, 10);
  }

  it('13-oct + 1 mes termina (exclusivo) el 13-nov', () => {
    expect(endDateFor('2026-10-13', 1)).toBe('2026-11-13');
  });

  it('31-ene + 1 mes (año no bisiesto) termina el 1-mar: cubre hasta el 28-feb', () => {
    const membership = create('2026-01-31', 1);

    expect(membership.endDate.toISOString().slice(0, 10)).toBe('2026-03-01');
    expect(membership.isActive(new Date('2026-02-28T00:00:00.000Z'))).toBe(
      true,
    );
  });

  it('30-ene + 1 mes (año no bisiesto) termina el 1-mar', () => {
    expect(endDateFor('2026-01-30', 1)).toBe('2026-03-01');
  });

  it('29-ene + 1 mes (año no bisiesto) termina el 1-mar', () => {
    expect(endDateFor('2026-01-29', 1)).toBe('2026-03-01');
  });

  it('31-ene + 1 mes (año bisiesto) termina el 1-mar: cubre el 29-feb', () => {
    const membership = create('2028-01-31', 1);

    expect(membership.endDate.toISOString().slice(0, 10)).toBe('2028-03-01');
    expect(membership.isActive(new Date('2028-02-29T00:00:00.000Z'))).toBe(
      true,
    );
  });

  it('29-ene + 1 mes (año bisiesto) termina el 29-feb', () => {
    expect(endDateFor('2028-01-29', 1)).toBe('2028-02-29');
  });

  it('31-mar + 1 mes termina el 1-may', () => {
    expect(endDateFor('2026-03-31', 1)).toBe('2026-05-01');
  });

  it('30-nov + 3 meses termina el 1-mar (febrero no tiene día 30)', () => {
    expect(endDateFor('2026-11-30', 3)).toBe('2027-03-01');
  });

  it('31-dic + 1 mes termina el 31-ene (cambio de año)', () => {
    expect(endDateFor('2026-12-31', 1)).toBe('2027-01-31');
  });

  it('renovación encadenada: 31-ene +1 mes -> 1-mar; la siguiente empieza el 1-mar +1 mes -> 1-abr', () => {
    const first = create('2026-01-31', 1);
    const next = create(first.endDate.toISOString().slice(0, 10), 1);

    expect(first.endDate.toISOString().slice(0, 10)).toBe('2026-03-01');
    expect(next.startDate.getTime()).toBe(first.endDate.getTime());
    expect(next.endDate.toISOString().slice(0, 10)).toBe('2026-04-01');
  });

  it('15-nov + 12 meses termina el 15-nov del año siguiente', () => {
    expect(endDateFor('2026-11-15', 12)).toBe('2027-11-15');
  });
});
