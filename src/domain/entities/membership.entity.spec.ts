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
