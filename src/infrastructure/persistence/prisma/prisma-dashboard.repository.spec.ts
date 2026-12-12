import { PrismaService } from 'src/prisma/prisma.service';
import { DashboardRange } from 'src/shared/dashboard-period';
import { PrismaDashboardRepository } from './prisma-dashboard.repository';

/** Rebuilds the SQL of a tagged-template call; `$?` marks a bound parameter. */
function sqlOf(call: unknown[]): { text: string; values: unknown[] } {
  const [strings, ...values] = call as [TemplateStringsArray, ...unknown[]];
  return { text: strings.join('$?').replace(/\s+/g, ' ').trim(), values };
}

/** 1..30 November 2026 as Bogota calendar days (both ends inclusive). */
const RANGE: DashboardRange = {
  start: new Date('2026-11-01T05:00:00.000Z'),
  end: new Date('2026-12-01T04:59:59.999Z'),
};

type RawRows = Array<Record<string, unknown>>;

function setup() {
  const prisma = {
    $queryRaw: jest.fn<Promise<RawRows>, unknown[]>(),
    payment: { aggregate: jest.fn(), groupBy: jest.fn() },
    sale: { aggregate: jest.fn(), groupBy: jest.fn() },
    customer: { count: jest.fn() },
    product: { count: jest.fn(), findMany: jest.fn() },
    membership: { count: jest.fn() },
  };

  /**
   * Answers each raw query by its SQL text so the tests do not depend on the
   * order in which the repository issues them.
   */
  const rawAnswers: Array<{ match: string; rows: RawRows }> = [];
  prisma.$queryRaw.mockImplementation(async (...call: unknown[]) => {
    const { text } = sqlOf(call);
    const answer = rawAnswers.find((candidate) =>
      text.includes(candidate.match),
    );
    return answer?.rows ?? [];
  });

  return {
    prisma,
    rawAnswers,
    repository: new PrismaDashboardRepository(
      prisma as unknown as PrismaService,
    ),
  };
}

/** Raw calls whose SQL contains `fragment`. */
function rawCallsContaining(
  prisma: ReturnType<typeof setup>['prisma'],
  fragment: string,
) {
  return prisma.$queryRaw.mock.calls
    .map((call) => sqlOf(call))
    .filter((sql) => sql.text.includes(fragment));
}

describe('PrismaDashboardRepository', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  describe('membership KPIs (active / expiring soon)', () => {
    function mockCommonQueries(prisma: ReturnType<typeof setup>['prisma']) {
      prisma.sale.aggregate.mockResolvedValue({ _sum: { pendingBalance: 0 } });
      prisma.product.count.mockResolvedValue(0);
      prisma.membership.count.mockResolvedValue(0);
    }

    it('counts DISTINCT customers covered today (start <= today < end), excluding cancelled memberships and cancelled sales', async () => {
      // 10:00 in Bogota on 2026-12-11.
      jest.useFakeTimers({ now: new Date('2026-12-11T15:00:00.000Z') });
      const { repository, prisma, rawAnswers } = setup();
      mockCommonQueries(prisma);
      rawAnswers.push({
        match: 'active_count',
        rows: [{ active_count: 42n, expiring_soon_count: 6n }],
      });

      const result = await repository.getBusinessSnapshot({
        lowStockThreshold: 5,
        expiringSoonDays: 7,
      });

      expect(result.isSuccess()).toBe(true);
      expect(result.getValue()).toMatchObject({
        activeMemberships: 42,
        expiringSoonMemberships: 6,
      });

      const [kpis] = rawCallsContaining(prisma, 'active_count');
      expect(kpis).toBeDefined();
      expect(kpis.text).toContain('COUNT(DISTINCT');
      expect(kpis.text).toContain('m."status" <> \'CANCELLED\'');
      expect(kpis.text).toContain('s."status" <> \'CANCELLED\'');
      expect(kpis.text).toContain('m."start_date" <= $?::date');
      expect(kpis.text).toContain('m."end_date" > $?::date');
      // Today and the expiring limit travel as bound parameters.
      expect(kpis.values).toContain('2026-12-11');
      expect(kpis.values).toContain('2026-12-18');
      // The old "status = ACTIVE" counts are gone: they counted memberships
      // (not customers) and included rows the expiration cron has not
      // processed yet.
      expect(prisma.membership.count).not.toHaveBeenCalled();
    });

    it('expiring soon: end in (today, today + N] and no other valid membership covering the day it ends', async () => {
      jest.useFakeTimers({ now: new Date('2026-12-11T15:00:00.000Z') });
      const { repository, prisma, rawAnswers } = setup();
      mockCommonQueries(prisma);
      rawAnswers.push({
        match: 'active_count',
        rows: [{ active_count: 1n, expiring_soon_count: 0n }],
      });

      await repository.getBusinessSnapshot({
        lowStockThreshold: 5,
        expiringSoonDays: 3,
      });

      const [kpis] = rawCallsContaining(prisma, 'active_count');
      expect(kpis.text).toContain('"end_date" <= $?::date');
      expect(kpis.text).toContain('NOT EXISTS');
      // A renewal covers the expiring membership's end day.
      expect(kpis.text).toContain(
        'later."start_date" <= active."end_date" AND later."end_date" > active."end_date"',
      );
      expect(kpis.values).toContain('2026-12-14');
    });

    it('uses the Bogota calendar day: 23:00 in Bogota is still the previous UTC day', async () => {
      // 2026-12-11T04:00Z is 23:00 on 2026-12-10 in Bogota.
      jest.useFakeTimers({ now: new Date('2026-12-11T04:00:00.000Z') });
      const { repository, prisma, rawAnswers } = setup();
      mockCommonQueries(prisma);
      rawAnswers.push({
        match: 'active_count',
        rows: [{ active_count: 0n, expiring_soon_count: 0n }],
      });

      await repository.getBusinessSnapshot({
        lowStockThreshold: 5,
        expiringSoonDays: 7,
      });

      const [kpis] = rawCallsContaining(prisma, 'active_count');
      expect(kpis.values).toContain('2026-12-10');
      expect(kpis.values).toContain('2026-12-17');
      expect(kpis.values).not.toContain('2026-12-11');
    });

    it('membership overview uses the same active / expiring rule', async () => {
      jest.useFakeTimers({ now: new Date('2026-12-11T15:00:00.000Z') });
      const { repository, prisma, rawAnswers } = setup();
      prisma.membership.count.mockResolvedValue(3);
      rawAnswers.push({
        match: 'active_count',
        rows: [{ active_count: 9n, expiring_soon_count: 2n }],
      });

      const result = await repository.getMembershipOverview(RANGE, 7);

      expect(result.isSuccess()).toBe(true);
      expect(result.getValue()).toMatchObject({
        activeCount: 9,
        expiringSoonCount: 2,
      });
      const [kpis] = rawCallsContaining(prisma, 'active_count');
      expect(kpis.text).toContain('COUNT(DISTINCT');
      expect(kpis.text).toContain('NOT EXISTS');
      expect(kpis.values).toEqual(
        expect.arrayContaining(['2026-12-11', '2026-12-18']),
      );
      // Only newCount and cancelledCount still use membership.count, and
      // neither filters by status ACTIVE.
      for (const [args] of prisma.membership.count.mock.calls as Array<
        [{ where: { status?: unknown } }]
      >) {
        expect(args.where.status).not.toBe('ACTIVE');
      }
    });
  });
});
