import { PrismaService } from 'src/prisma/prisma.service';
import { PrismaMembershipPlanRepository } from './prisma-membership-plan.repository';

const ACTIVE_PLAN_ID = '55555555-5555-4555-8555-555555555555';
const INACTIVE_PLAN_ID = '66666666-6666-4666-8666-666666666666';

function planRecord(id: string, name: string, isActive: boolean) {
  return {
    id,
    name,
    durationDays: 30,
    durationMonths: null,
    price: 80_000,
    isActive,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  };
}

function setup() {
  const findMany = jest.fn();
  const prisma = {
    membershipPlan: { findMany },
  } as unknown as PrismaService;

  return { repository: new PrismaMembershipPlanRepository(prisma), findMany };
}

describe('PrismaMembershipPlanRepository.findAll', () => {
  it('does not filter by isActive so inactive plans are listed too', async () => {
    const { repository, findMany } = setup();
    findMany.mockResolvedValue([]);

    await repository.findAll();

    const args = findMany.mock.calls[0][0] ?? {};
    expect(args).not.toHaveProperty('where');
  });

  it('requests a stable order: name ascending, then id as tiebreaker', async () => {
    const { repository, findMany } = setup();
    findMany.mockResolvedValue([]);

    await repository.findAll();

    expect(findMany).toHaveBeenCalledWith({
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
  });

  it('maps active and inactive records preserving isActive', async () => {
    const { repository, findMany } = setup();
    findMany.mockResolvedValue([
      planRecord(ACTIVE_PLAN_ID, 'Active plan', true),
      planRecord(INACTIVE_PLAN_ID, 'Inactive plan', false),
    ]);

    const result = await repository.findAll();

    expect(result.isSuccess()).toBe(true);
    expect(result.getValue().map((plan) => [plan.id, plan.isActive])).toEqual([
      [ACTIVE_PLAN_ID, true],
      [INACTIVE_PLAN_ID, false],
    ]);
  });
});
