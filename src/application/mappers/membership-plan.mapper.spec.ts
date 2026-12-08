import { MembershipPlan } from 'src/domain/entities/membership-plan.entity';
import { MembershipPlanMapper } from './membership-plan.mapper';

const PLAN_ID = '55555555-5555-4555-8555-555555555555';

function persistedPlan(isActive: boolean): MembershipPlan {
  return MembershipPlan.fromPersistence({
    id: PLAN_ID,
    name: 'Monthly plan',
    durationDays: null,
    durationMonths: 1,
    price: 80_000,
    isActive,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  });
}

describe('MembershipPlanMapper.toResponseDTO', () => {
  it('exposes status = true for an active plan', () => {
    expect(MembershipPlanMapper.toResponseDTO(persistedPlan(true))).toEqual({
      id: PLAN_ID,
      name: 'Monthly plan',
      durationDays: null,
      durationMonths: 1,
      price: 80_000,
      status: true,
    });
  });

  it('exposes status = false for an inactive plan', () => {
    expect(MembershipPlanMapper.toResponseDTO(persistedPlan(false))).toEqual(
      expect.objectContaining({ id: PLAN_ID, status: false }),
    );
  });
});
