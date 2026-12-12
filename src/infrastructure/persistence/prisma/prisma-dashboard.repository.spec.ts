import { RepositoryError } from 'src/domain/errors/repository.error';
import {
  DashboardBusinessSnapshot,
  DashboardPeriodTotals,
} from 'src/domain/repositories/dashboard.repository';
import { PrismaService } from 'src/prisma/prisma.service';
import { Result } from 'src/shared/result';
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

/** The 30 days right before RANGE (what the summary compares against). */
const PREVIOUS_RANGE: DashboardRange = {
  start: new Date('2026-10-02T05:00:00.000Z'),
  end: new Date('2026-11-01T04:59:59.999Z'),
};

const SNAPSHOT_OPTIONS = { lowStockThreshold: 5, expiringSoonDays: 7 };

type RawRows = Array<Record<string, unknown>>;

function setup() {
  const prisma = {
    $queryRaw: jest.fn<Promise<RawRows>, unknown[]>(),
    payment: { aggregate: jest.fn(), groupBy: jest.fn() },
    sale: { aggregate: jest.fn(), groupBy: jest.fn() },
    customer: { count: jest.fn() },
    product: { count: jest.fn(), findMany: jest.fn() },
    membership: { count: jest.fn() },
    $executeRaw: jest.fn(async () => 0),
    // Runs the work on the same mock, so each query mock serves both the
    // root client and the transaction client.
    $transaction: jest.fn(async (work: (client: unknown) => Promise<unknown>) =>
      work(prisma),
    ),
  };

  // Neutral answers so every summary read succeeds unless a test overrides
  // the query it is about.
  prisma.payment.aggregate.mockResolvedValue({ _sum: { amount: 0 } });
  prisma.sale.groupBy.mockResolvedValue([]);
  prisma.sale.aggregate.mockResolvedValue({ _sum: { pendingBalance: 0 } });
  prisma.customer.count.mockResolvedValue(0);
  prisma.product.count.mockResolvedValue(0);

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

/** Current-period totals of the summary read (the old getPeriodTotals). */
async function summaryCurrent(
  repository: PrismaDashboardRepository,
  range: DashboardRange,
) {
  const result = await repository.getSummaryData(
    range,
    PREVIOUS_RANGE,
    SNAPSHOT_OPTIONS,
  );
  return result.isFailure()
    ? Result.fail<DashboardPeriodTotals, RepositoryError>(result.getError())
    : Result.ok<DashboardPeriodTotals, RepositoryError>(
        result.getValue().current,
      );
}

/** Business snapshot of the summary read (the old getBusinessSnapshot). */
async function summarySnapshot(
  repository: PrismaDashboardRepository,
  options: { lowStockThreshold: number; expiringSoonDays: number },
) {
  const result = await repository.getSummaryData(
    RANGE,
    PREVIOUS_RANGE,
    options,
  );
  return result.isFailure()
    ? Result.fail<DashboardBusinessSnapshot, RepositoryError>(result.getError())
    : Result.ok<DashboardBusinessSnapshot, RepositoryError>(
        result.getValue().snapshot,
      );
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

      const result = await summarySnapshot(repository, {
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
      // Only memberships still running after today can be active or cover a
      // renewal, so the CTE prunes the (large) expired history up front.
      expect(kpis.text).toContain(
        `AND s."status" <> 'CANCELLED' AND m."end_date" > $?::date ), active AS`,
      );
      // Bound params in order: valid CTE today, active start, active end, limit.
      expect(kpis.values).toEqual([
        '2026-12-11',
        '2026-12-11',
        '2026-12-11',
        '2026-12-18',
      ]);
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

      await summarySnapshot(repository, {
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

      await summarySnapshot(repository, {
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

  describe('getSummaryData: period totals', () => {
    function mockTotals(prisma: ReturnType<typeof setup>['prisma']) {
      prisma.payment.aggregate.mockResolvedValue({ _sum: { amount: 700_000 } });
      prisma.sale.groupBy.mockResolvedValue([
        {
          status: 'PAID',
          _count: { _all: 4 },
          _sum: { total: 1_000_000, pendingBalance: 0 },
        },
        {
          status: 'PENDING',
          _count: { _all: 2 },
          _sum: { total: 500_000, pendingBalance: 300_000 },
        },
        {
          status: 'CANCELLED',
          _count: { _all: 3 },
          _sum: { total: 9_999_999, pendingBalance: 0 },
        },
      ]);
      prisma.customer.count.mockResolvedValue(5);
    }

    it('payments exclude cancelled sales and use the inclusive range bounds', async () => {
      const { repository, prisma } = setup();
      mockTotals(prisma);

      await summaryCurrent(repository, RANGE);

      expect(prisma.payment.aggregate).toHaveBeenCalledWith({
        _sum: { amount: true },
        where: {
          createdAt: { gte: RANGE.start, lte: RANGE.end },
          sale: { status: { not: 'CANCELLED' } },
        },
      });
      expect(prisma.sale.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { createdAt: { gte: RANGE.start, lte: RANGE.end } },
        }),
      );
      expect(prisma.customer.count).toHaveBeenCalledWith({
        where: { createdAt: { gte: RANGE.start, lte: RANGE.end } },
      });
    });

    it('cancelled sales are counted apart and never add to totals or balance', async () => {
      const { repository, prisma } = setup();
      mockTotals(prisma);

      const result = await summaryCurrent(repository, RANGE);

      expect(result.getValue()).toEqual({
        paymentsReceived: 700_000,
        salesTotal: 1_500_000,
        salesCount: 6,
        paidSalesCount: 4,
        pendingSalesCount: 2,
        cancelledSalesCount: 3,
        pendingBalance: 300_000,
        newCustomers: 5,
      });
    });

    it('an inverted range fails with VALIDATION without querying', async () => {
      const { repository, prisma } = setup();

      const result = await summaryCurrent(repository, {
        start: RANGE.end,
        end: RANGE.start,
      });

      expect(result.getError().code).toBe('VALIDATION');
      expect(prisma.payment.aggregate).not.toHaveBeenCalled();
    });

    it('maps a database error to a failed Result instead of throwing', async () => {
      const { repository, prisma } = setup();
      mockTotals(prisma);
      prisma.payment.aggregate.mockRejectedValue(new Error('connection lost'));

      const result = await summaryCurrent(repository, RANGE);

      expect(result.isFailure()).toBe(true);
    });
  });

  describe('getSummaryData: snapshot (stock and receivables)', () => {
    it('accounts receivable sums only PENDING sales; inventory value is stock x price in bigint', async () => {
      jest.useFakeTimers({ now: new Date('2026-12-11T15:00:00.000Z') });
      const { repository, prisma, rawAnswers } = setup();
      prisma.sale.aggregate.mockResolvedValue({
        _sum: { pendingBalance: 900_000 },
      });
      prisma.product.count.mockResolvedValue(0);
      rawAnswers.push({ match: 'AS value', rows: [{ value: 5_500_000n }] });

      const result = await summarySnapshot(repository, {
        lowStockThreshold: 5,
        expiringSoonDays: 7,
      });

      expect(prisma.sale.aggregate).toHaveBeenCalledWith({
        _sum: { pendingBalance: true },
        where: { status: 'PENDING' },
      });
      expect(prisma.product.count).toHaveBeenCalledWith({
        where: { isActive: true, stock: { gt: 0, lte: 5 } },
      });
      expect(result.getValue()).toMatchObject({
        accountsReceivable: 900_000,
        inventoryValue: 5_500_000,
      });
      const [inventory] = rawCallsContaining(prisma, 'AS value');
      expect(inventory.text).toContain('"stock"::bigint * "price"::bigint');
      expect(inventory.text).toContain('"is_active" = true');
    });

    it('rejects an out-of-range threshold without querying', async () => {
      const { repository, prisma } = setup();

      const result = await summarySnapshot(repository, {
        lowStockThreshold: -1,
        expiringSoonDays: 7,
      });

      expect(result.getError().code).toBe('VALIDATION');
      expect(prisma.$queryRaw).not.toHaveBeenCalled();
    });
  });

  describe('getRevenueSeries', () => {
    it('buckets in Bogota time (UTC-5), excludes cancelled sales and binds every parameter', async () => {
      const { repository, prisma } = setup();
      prisma.$queryRaw.mockResolvedValueOnce([
        {
          bucket: '2026-11-02',
          payments: 1_000n,
          sales_total: 2_000n,
          sales_count: 1n,
        },
      ]);

      const result = await repository.getRevenueSeries(RANGE, 'week');

      expect(result.getValue()).toEqual([
        {
          bucket: '2026-11-02',
          payments: 1_000,
          salesTotal: 2_000,
          salesCount: 1,
        },
      ]);
      const { text, values } = sqlOf(prisma.$queryRaw.mock.calls[0]);
      expect(text).toContain(
        'date_trunc($?::text, p."created_at" - interval \'5 hours\')',
      );
      expect(text).toContain(
        'date_trunc($?::text, s."created_at" - interval \'5 hours\')',
      );
      expect(text).toContain('JOIN "sales" s ON s."id" = p."sale_id"');
      expect(text.match(/s\."status" <> 'CANCELLED'/g)).toHaveLength(2);
      expect(text).toContain('p."created_at" >= $?::timestamp');
      expect(text).toContain('p."created_at" <= $?::timestamp');
      expect(text).toContain('s."created_at" <= $?::timestamp');
      // Granularity and bounds are bound parameters, never concatenated.
      expect(values).toEqual([
        'week',
        RANGE.start.toISOString(),
        RANGE.end.toISOString(),
        'week',
        RANGE.start.toISOString(),
        RANGE.end.toISOString(),
      ]);
    });

    it('rejects an unknown granularity without querying', async () => {
      const { repository, prisma } = setup();

      const result = await repository.getRevenueSeries(
        RANGE,
        'year' as unknown as 'day',
      );

      expect(result.getError().code).toBe('VALIDATION');
      expect(prisma.$queryRaw).not.toHaveBeenCalled();
    });
  });

  describe('getPaymentsByMethod', () => {
    it('excludes cancelled sales and always returns CASH, CARD and TRANSFER', async () => {
      const { repository, prisma } = setup();
      prisma.payment.groupBy.mockResolvedValue([
        { method: 'TRANSFER', _sum: { amount: 300 }, _count: { _all: 1 } },
        { method: 'CASH', _sum: { amount: 700 }, _count: { _all: 2 } },
      ]);

      const result = await repository.getPaymentsByMethod(RANGE);

      expect(prisma.payment.groupBy).toHaveBeenCalledWith({
        by: ['method'],
        _sum: { amount: true },
        _count: { _all: true },
        where: {
          createdAt: { gte: RANGE.start, lte: RANGE.end },
          sale: { status: { not: 'CANCELLED' } },
        },
      });
      expect(result.getValue()).toEqual({
        total: 1_000,
        count: 3,
        byMethod: [
          { method: 'CASH', amount: 700, count: 2 },
          { method: 'CARD', amount: 0, count: 0 },
          { method: 'TRANSFER', amount: 300, count: 1 },
        ],
      });
    });
  });

  describe('getTopProducts', () => {
    it('only products from non-cancelled sales in range, with LIMIT bound', async () => {
      const { repository, prisma } = setup();
      prisma.$queryRaw.mockResolvedValueOnce([
        { productId: 'p1', name: 'Agua', quantity: 12n, revenue: 36_000n },
      ]);

      const result = await repository.getTopProducts(RANGE, 10);

      expect(result.getValue()).toEqual([
        { productId: 'p1', name: 'Agua', quantity: 12, revenue: 36_000 },
      ]);
      const { text, values } = sqlOf(prisma.$queryRaw.mock.calls[0]);
      expect(text).toContain('sd."product_id" IS NOT NULL');
      expect(text).toContain('s."status" <> \'CANCELLED\'');
      expect(text).toContain('s."created_at" >= $?::timestamp');
      expect(text).toContain('s."created_at" <= $?::timestamp');
      expect(text).toContain(
        'ORDER BY quantity DESC, revenue DESC, p."name" ASC LIMIT $?::int',
      );
      expect(values).toEqual([
        RANGE.start.toISOString(),
        RANGE.end.toISOString(),
        10,
      ]);
    });

    it('rejects a limit outside 1..100 without querying', async () => {
      const { repository, prisma } = setup();

      for (const limit of [0, 101, 1.5]) {
        const result = await repository.getTopProducts(RANGE, limit);
        expect(result.getError().code).toBe('VALIDATION');
      }
      expect(prisma.$queryRaw).not.toHaveBeenCalled();
    });
  });

  describe('getSalesByCategory', () => {
    it('only product lines of non-cancelled sales in range, grouped by category', async () => {
      const { repository, prisma } = setup();
      prisma.$queryRaw.mockResolvedValueOnce([
        { categoryId: 'c1', name: 'Bebidas', quantity: 3n, revenue: 9_000n },
      ]);

      const result = await repository.getSalesByCategory(RANGE);

      expect(result.getValue()).toEqual([
        { categoryId: 'c1', name: 'Bebidas', quantity: 3, revenue: 9_000 },
      ]);
      const { text, values } = sqlOf(prisma.$queryRaw.mock.calls[0]);
      expect(text).toContain('JOIN "categories" c ON c."id" = p."category_id"');
      expect(text).toContain('s."status" <> \'CANCELLED\'');
      expect(text).toContain('GROUP BY c."id", c."name"');
      expect(values).toEqual([
        RANGE.start.toISOString(),
        RANGE.end.toISOString(),
      ]);
    });
  });

  describe('getNewCustomersSeries', () => {
    it('buckets customers by Bogota day with bound parameters', async () => {
      const { repository, prisma } = setup();
      prisma.$queryRaw.mockResolvedValueOnce([
        { bucket: '2026-11-03', count: 2n },
      ]);

      const result = await repository.getNewCustomersSeries(RANGE, 'day');

      expect(result.getValue()).toEqual([{ bucket: '2026-11-03', count: 2 }]);
      const { text, values } = sqlOf(prisma.$queryRaw.mock.calls[0]);
      expect(text).toContain(
        'date_trunc($?::text, "created_at" - interval \'5 hours\')',
      );
      expect(text).toContain('FROM "customers"');
      expect(values).toEqual([
        'day',
        RANGE.start.toISOString(),
        RANGE.end.toISOString(),
      ]);
    });
  });

  describe('getStockOverview', () => {
    it('low-stock list includes out-of-stock active products, sorted by stock then name', async () => {
      const { repository, prisma, rawAnswers } = setup();
      prisma.product.count.mockResolvedValue(1);
      prisma.product.findMany.mockResolvedValue([
        {
          id: 'p1',
          name: 'Agua',
          stock: 0,
          price: 3_000,
          category: { name: 'Bebidas' },
        },
      ]);
      rawAnswers.push({ match: 'AS value', rows: [{ value: 0n }] });

      const result = await repository.getStockOverview(5, 20);

      expect(prisma.product.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { isActive: true, stock: { lte: 5 } },
          orderBy: [{ stock: 'asc' }, { name: 'asc' }],
          take: 20,
        }),
      );
      expect(prisma.product.count).toHaveBeenCalledWith({
        where: { isActive: true, stock: 0 },
      });
      expect(result.getValue().lowStock).toEqual([
        {
          id: 'p1',
          name: 'Agua',
          stock: 0,
          price: 3_000,
          categoryName: 'Bebidas',
        },
      ]);
    });
  });

  describe('getMembershipOverview (period figures)', () => {
    it('new memberships by createdAt; cancelled by updatedAt; plan revenue excludes cancelled sales', async () => {
      jest.useFakeTimers({ now: new Date('2026-12-11T15:00:00.000Z') });
      const { repository, prisma, rawAnswers } = setup();
      prisma.membership.count
        .mockResolvedValueOnce(10)
        .mockResolvedValueOnce(2);
      rawAnswers.push({
        match: 'membership_plans',
        rows: [
          { planId: 'm1', name: 'Mensual', planCount: 8n, revenue: 800_000n },
        ],
      });

      const result = await repository.getMembershipOverview(RANGE, 7);

      expect(prisma.membership.count).toHaveBeenNthCalledWith(1, {
        where: { createdAt: { gte: RANGE.start, lte: RANGE.end } },
      });
      expect(prisma.membership.count).toHaveBeenNthCalledWith(2, {
        where: {
          status: 'CANCELLED',
          updatedAt: { gte: RANGE.start, lte: RANGE.end },
        },
      });
      expect(result.getValue()).toMatchObject({
        newCount: 10,
        cancelledCount: 2,
        revenueByPlan: [
          { planId: 'm1', name: 'Mensual', count: 8, revenue: 800_000 },
        ],
      });
      const [plans] = rawCallsContaining(prisma, 'membership_plans');
      expect(plans.text).toContain('s."status" <> \'CANCELLED\'');
      expect(plans.values).toEqual([
        RANGE.start.toISOString(),
        RANGE.end.toISOString(),
      ]);
    });

    it('rejects expiringDays outside 1..365 without querying', async () => {
      const { repository, prisma } = setup();

      const result = await repository.getMembershipOverview(RANGE, 0);

      expect(result.getError().code).toBe('VALIDATION');
      expect(prisma.$queryRaw).not.toHaveBeenCalled();
    });
  });

  describe('getSummaryData: consistent snapshot (D6)', () => {
    function mockEverything(prisma: ReturnType<typeof setup>['prisma']) {
      prisma.payment.aggregate.mockResolvedValue({ _sum: { amount: 0 } });
      prisma.sale.groupBy.mockResolvedValue([]);
      prisma.customer.count.mockResolvedValue(0);
      prisma.sale.aggregate.mockResolvedValue({ _sum: { pendingBalance: 0 } });
      prisma.product.count.mockResolvedValue(0);
    }

    it('runs every read inside one read-only REPEATABLE READ transaction', async () => {
      const { repository, prisma } = setup();
      mockEverything(prisma);
      prisma.$transaction.mockImplementation(
        async (work: (client: unknown) => Promise<unknown>) => {
          // Nothing may be read before the transaction starts.
          expect(prisma.payment.aggregate).not.toHaveBeenCalled();
          return work(prisma);
        },
      );

      const result = await repository.getSummaryData(
        RANGE,
        PREVIOUS_RANGE,
        SNAPSHOT_OPTIONS,
      );

      expect(result.isSuccess()).toBe(true);
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), {
        isolationLevel: 'RepeatableRead',
        maxWait: 5000,
        timeout: 10000,
      });
      const [readOnly] = prisma.$executeRaw.mock.calls as unknown as Array<
        [TemplateStringsArray]
      >;
      expect(readOnly[0].join('')).toBe('SET TRANSACTION READ ONLY');
      // Current and previous period totals.
      expect(prisma.payment.aggregate).toHaveBeenCalledTimes(2);
      expect(prisma.payment.aggregate).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            createdAt: { gte: PREVIOUS_RANGE.start, lte: PREVIOUS_RANGE.end },
          }),
        }),
      );
    });

    it('issues the queries one after another (an interactive transaction client is not parallel-safe)', async () => {
      const { repository, prisma } = setup();
      mockEverything(prisma);
      let inFlight = 0;
      let maxInFlight = 0;
      const track =
        <T>(value: T) =>
        async () => {
          inFlight += 1;
          maxInFlight = Math.max(maxInFlight, inFlight);
          await Promise.resolve();
          inFlight -= 1;
          return value;
        };
      prisma.payment.aggregate.mockImplementation(
        track({ _sum: { amount: 0 } }),
      );
      prisma.sale.groupBy.mockImplementation(track([]));
      prisma.customer.count.mockImplementation(track(0));
      prisma.product.count.mockImplementation(track(0));
      prisma.$queryRaw.mockImplementation(track([]));

      await repository.getSummaryData(RANGE, PREVIOUS_RANGE, SNAPSHOT_OPTIONS);

      expect(maxInFlight).toBe(1);
    });

    it('validates ranges and options before opening the transaction', async () => {
      const { repository, prisma } = setup();

      const invertedPrevious = await repository.getSummaryData(
        RANGE,
        { start: PREVIOUS_RANGE.end, end: PREVIOUS_RANGE.start },
        SNAPSHOT_OPTIONS,
      );
      const badOptions = await repository.getSummaryData(
        RANGE,
        PREVIOUS_RANGE,
        { lowStockThreshold: 5, expiringSoonDays: 0 },
      );

      expect(invertedPrevious.getError().code).toBe('VALIDATION');
      expect(badOptions.getError().code).toBe('VALIDATION');
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });
});
