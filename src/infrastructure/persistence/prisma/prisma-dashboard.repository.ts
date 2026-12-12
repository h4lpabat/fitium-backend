import { Injectable } from '@nestjs/common';
import {
  DashboardBusinessSnapshot,
  DashboardCategorySale,
  DashboardCustomerBucket,
  DashboardMembershipOverview,
  DashboardPaymentMethod,
  DashboardPaymentMethodBreakdown,
  DashboardPaymentMethodTotal,
  DashboardPeriodTotals,
  DashboardPlanRevenue,
  DashboardRepository,
  DashboardRevenueBucket,
  DashboardSnapshotOptions,
  DashboardStockOverview,
  DashboardSummaryData,
  DashboardTopProduct,
} from 'src/domain/repositories/dashboard.repository';
import { RepositoryError } from 'src/domain/errors/repository.error';
import {
  MembershipStatus,
  PaymentMethod,
  Prisma,
  SaleStatus,
} from 'src/generated/prisma/client';
import { PrismaService } from 'src/prisma/prisma.service';
import { bogotaToday, toDateOnlyString } from 'src/shared/bogota-date';
import {
  DashboardGranularity,
  DashboardRange,
  isDashboardRangeOrdered,
} from 'src/shared/dashboard-period';
import { Result } from 'src/shared/result';
import { mapPrismaError } from './prisma-error.mapper';

const DASHBOARD_ENTITY = 'DASHBOARD';
const DAY_MS = 24 * 60 * 60 * 1000;

/** Root client or the client of an interactive transaction. */
type DashboardReadClient = Prisma.TransactionClient;

const METHOD_NAMES: Record<PaymentMethod, DashboardPaymentMethod> = {
  [PaymentMethod.CASH]: 'CASH',
  [PaymentMethod.CARD]: 'CARD',
  [PaymentMethod.TRANSFER]: 'TRANSFER',
};

/**
 * Implementación Prisma de los agregados del dashboard.
 *
 * Reglas de negocio aplicadas en todas las consultas:
 * - Las ventas `CANCELLED` NO cuentan: ni su `total`, ni sus pagos, ni sus
 *   líneas. Al anular una venta sus pagos no se borran, pero el dinero se
 *   devuelve; contarlos inflaría los ingresos.
 * - "Cobrado" (`paymentsReceived`) usa `payments.createdAt`; "facturado"
 *   (`salesTotal`) usa `sales.createdAt`. Un abono de una venta de otro día
 *   cuenta como ingreso del día en que se cobró.
 * - Los días son de calendario de Bogotá. Las columnas son
 *   `TIMESTAMP(3)` sin zona que guardan UTC, así que se les resta el desfase
 *   fijo de 5 h (`AT TIME ZONE` interpretaría el valor al revés).
 */
@Injectable()
export class PrismaDashboardRepository implements DashboardRepository {
  constructor(private readonly _prismaService: PrismaService) {}

  /**
   * Everything `GET /dashboard/summary` reads, from ONE consistent snapshot:
   * a read-only REPEATABLE READ transaction (same approach as the
   * cash-register summary). Without it, a sale committed between two of the
   * ~16 queries could show up in `salesTotal` but not in `paymentsReceived`.
   * Queries run one after another: an interactive transaction client does
   * not accept parallel queries.
   */
  async getSummaryData(
    range: DashboardRange,
    previousRange: DashboardRange,
    options: DashboardSnapshotOptions,
  ): Promise<Result<DashboardSummaryData, RepositoryError>> {
    const inputError =
      this.validateRange(range) ??
      this.validateRange(previousRange) ??
      this.validateSnapshotOptions(options);
    if (inputError !== null) {
      return Result.fail(inputError);
    }

    try {
      const data = await this._prismaService.$transaction(
        async (tx) => {
          // Prisma has no "read only" option: it is set on the transaction
          // itself (PostgreSQL allows it before the first write).
          await tx.$executeRaw`SET TRANSACTION READ ONLY`;

          const current = await this.readPeriodTotals(tx, range);
          const previous = await this.readPeriodTotals(tx, previousRange);
          const snapshot = await this.readBusinessSnapshot(tx, options);

          return { current, previous, snapshot };
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
          maxWait: 5000,
          timeout: 10000,
        },
      );

      return Result.ok(data);
    } catch (error) {
      return this.failure(error, 'Error calculando el resumen del dashboard');
    }
  }

  private async readPeriodTotals(
    client: DashboardReadClient,
    range: DashboardRange,
  ): Promise<DashboardPeriodTotals> {
    const payments = await client.payment.aggregate({
      _sum: { amount: true },
      where: {
        createdAt: { gte: range.start, lte: range.end },
        sale: { status: { not: SaleStatus.CANCELLED } },
      },
    });
    const saleGroups = await client.sale.groupBy({
      by: ['status'],
      _count: { _all: true },
      _sum: { total: true, pendingBalance: true },
      where: {
        createdAt: { gte: range.start, lte: range.end },
      },
    });
    const newCustomers = await client.customer.count({
      where: {
        createdAt: { gte: range.start, lte: range.end },
      },
    });

    let salesTotal = 0;
    let salesCount = 0;
    let paidSalesCount = 0;
    let pendingSalesCount = 0;
    let cancelledSalesCount = 0;
    let pendingBalance = 0;

    for (const group of saleGroups) {
      const count = toNumber(group._count._all);

      if (group.status === SaleStatus.CANCELLED) {
        cancelledSalesCount += count;
        continue;
      }

      salesCount += count;
      salesTotal += toNumber(group._sum.total);

      if (group.status === SaleStatus.PAID) {
        paidSalesCount += count;
      } else if (group.status === SaleStatus.PENDING) {
        pendingSalesCount += count;
        pendingBalance += toNumber(group._sum.pendingBalance);
      }
    }

    return {
      paymentsReceived: toNumber(payments._sum.amount),
      salesTotal,
      salesCount,
      paidSalesCount,
      pendingSalesCount,
      cancelledSalesCount,
      pendingBalance,
      newCustomers: toNumber(newCustomers),
    };
  }

  private async readBusinessSnapshot(
    client: DashboardReadClient,
    options: DashboardSnapshotOptions,
  ): Promise<DashboardBusinessSnapshot> {
    const receivable = await client.sale.aggregate({
      _sum: { pendingBalance: true },
      where: { status: SaleStatus.PENDING },
    });
    const membershipKpis = await this.getMembershipKpis(
      client,
      options.expiringSoonDays,
    );
    const totalProducts = await client.product.count();
    const activeProducts = await client.product.count({
      where: { isActive: true },
    });
    const outOfStockProducts = await client.product.count({
      where: { isActive: true, stock: 0 },
    });
    const lowStockProducts = await client.product.count({
      where: {
        isActive: true,
        stock: { gt: 0, lte: options.lowStockThreshold },
      },
    });
    const inventoryValue = await this.getInventoryValue(client);

    return {
      accountsReceivable: toNumber(receivable._sum.pendingBalance),
      activeMemberships: membershipKpis.activeCount,
      expiringSoonMemberships: membershipKpis.expiringSoonCount,
      totalProducts: toNumber(totalProducts),
      activeProducts: toNumber(activeProducts),
      outOfStockProducts: toNumber(outOfStockProducts),
      lowStockProducts: toNumber(lowStockProducts),
      inventoryValue,
    };
  }

  async getRevenueSeries(
    range: DashboardRange,
    granularity: DashboardGranularity,
  ): Promise<Result<DashboardRevenueBucket[], RepositoryError>> {
    const rangeError = this.validateRange(range);
    if (rangeError !== null) {
      return Result.fail(rangeError);
    }
    const granularityError = this.validateGranularity(granularity);
    if (granularityError !== null) {
      return Result.fail(granularityError);
    }

    const start = range.start.toISOString();
    const end = range.end.toISOString();

    try {
      const rows = await this._prismaService.$queryRaw<
        Array<{
          bucket: string;
          payments: bigint;
          sales_total: bigint;
          sales_count: bigint;
        }>
      >`
        SELECT
          to_char(bucket_ts, 'YYYY-MM-DD') AS bucket,
          COALESCE(SUM(payments), 0)::bigint AS payments,
          COALESCE(SUM(sales_total), 0)::bigint AS sales_total,
          COALESCE(SUM(sales_count), 0)::bigint AS sales_count
        FROM (
          SELECT
            date_trunc(${granularity}::text, p."created_at" - interval '5 hours') AS bucket_ts,
            p."amount"::bigint AS payments,
            0::bigint AS sales_total,
            0::bigint AS sales_count
          FROM "payments" p
          JOIN "sales" s ON s."id" = p."sale_id"
          WHERE p."created_at" >= ${start}::timestamp
            AND p."created_at" <= ${end}::timestamp
            AND s."status" <> 'CANCELLED'
          UNION ALL
          SELECT
            date_trunc(${granularity}::text, s."created_at" - interval '5 hours') AS bucket_ts,
            0::bigint AS payments,
            s."total"::bigint AS sales_total,
            1::bigint AS sales_count
          FROM "sales" s
          WHERE s."created_at" >= ${start}::timestamp
            AND s."created_at" <= ${end}::timestamp
            AND s."status" <> 'CANCELLED'
        ) AS buckets
        GROUP BY bucket_ts
        ORDER BY bucket_ts
      `;

      return Result.ok(
        rows.map((row) => ({
          bucket: row.bucket,
          payments: toNumber(row.payments),
          salesTotal: toNumber(row.sales_total),
          salesCount: toNumber(row.sales_count),
        })),
      );
    } catch (error) {
      return this.failure(error, 'Error calculando la serie de ingresos');
    }
  }

  async getPaymentsByMethod(
    range: DashboardRange,
  ): Promise<Result<DashboardPaymentMethodBreakdown, RepositoryError>> {
    const rangeError = this.validateRange(range);
    if (rangeError !== null) {
      return Result.fail(rangeError);
    }

    try {
      const groups = await this._prismaService.payment.groupBy({
        by: ['method'],
        _sum: { amount: true },
        _count: { _all: true },
        where: {
          createdAt: { gte: range.start, lte: range.end },
          sale: { status: { not: SaleStatus.CANCELLED } },
        },
      });

      const byMethod: DashboardPaymentMethodTotal[] = [
        { method: 'CASH', amount: 0, count: 0 },
        { method: 'CARD', amount: 0, count: 0 },
        { method: 'TRANSFER', amount: 0, count: 0 },
      ];

      for (const group of groups) {
        const method = METHOD_NAMES[group.method];
        const target = byMethod.find((item) => item.method === method);
        if (target === undefined) {
          continue;
        }
        target.amount = toNumber(group._sum.amount);
        target.count = toNumber(group._count._all);
      }

      const total = byMethod.reduce((sum, item) => sum + item.amount, 0);
      const count = byMethod.reduce((sum, item) => sum + item.count, 0);

      return Result.ok({ total, count, byMethod });
    } catch (error) {
      return this.failure(error, 'Error calculando los pagos por método');
    }
  }

  async getTopProducts(
    range: DashboardRange,
    limit: number,
  ): Promise<Result<DashboardTopProduct[], RepositoryError>> {
    const rangeError = this.validateRange(range);
    if (rangeError !== null) {
      return Result.fail(rangeError);
    }
    const limitError = this.validateLimit(limit);
    if (limitError !== null) {
      return Result.fail(limitError);
    }

    const start = range.start.toISOString();
    const end = range.end.toISOString();

    try {
      const rows = await this._prismaService.$queryRaw<
        Array<{
          productId: string;
          name: string;
          quantity: bigint;
          revenue: bigint;
        }>
      >`
        SELECT
          p."id" AS "productId",
          p."name" AS name,
          COALESCE(SUM(sd."quantity"), 0)::bigint AS quantity,
          COALESCE(SUM(sd."subtotal"), 0)::bigint AS revenue
        FROM "sale_details" sd
        JOIN "sales" s ON s."id" = sd."sale_id"
        JOIN "products" p ON p."id" = sd."product_id"
        WHERE sd."product_id" IS NOT NULL
          AND s."status" <> 'CANCELLED'
          AND s."created_at" >= ${start}::timestamp
          AND s."created_at" <= ${end}::timestamp
        GROUP BY p."id", p."name"
        ORDER BY quantity DESC, revenue DESC, p."name" ASC
        LIMIT ${limit}::int
      `;

      return Result.ok(
        rows.map((row) => ({
          productId: row.productId,
          name: row.name,
          quantity: toNumber(row.quantity),
          revenue: toNumber(row.revenue),
        })),
      );
    } catch (error) {
      return this.failure(error, 'Error calculando los productos más vendidos');
    }
  }

  async getSalesByCategory(
    range: DashboardRange,
  ): Promise<Result<DashboardCategorySale[], RepositoryError>> {
    const rangeError = this.validateRange(range);
    if (rangeError !== null) {
      return Result.fail(rangeError);
    }

    const start = range.start.toISOString();
    const end = range.end.toISOString();

    try {
      const rows = await this._prismaService.$queryRaw<
        Array<{
          categoryId: string;
          name: string;
          quantity: bigint;
          revenue: bigint;
        }>
      >`
        SELECT
          c."id" AS "categoryId",
          c."name" AS name,
          COALESCE(SUM(sd."quantity"), 0)::bigint AS quantity,
          COALESCE(SUM(sd."subtotal"), 0)::bigint AS revenue
        FROM "sale_details" sd
        JOIN "sales" s ON s."id" = sd."sale_id"
        JOIN "products" p ON p."id" = sd."product_id"
        JOIN "categories" c ON c."id" = p."category_id"
        WHERE sd."product_id" IS NOT NULL
          AND s."status" <> 'CANCELLED'
          AND s."created_at" >= ${start}::timestamp
          AND s."created_at" <= ${end}::timestamp
        GROUP BY c."id", c."name"
        ORDER BY revenue DESC, c."name" ASC
      `;

      return Result.ok(
        rows.map((row) => ({
          categoryId: row.categoryId,
          name: row.name,
          quantity: toNumber(row.quantity),
          revenue: toNumber(row.revenue),
        })),
      );
    } catch (error) {
      return this.failure(error, 'Error calculando las ventas por categoría');
    }
  }

  async getNewCustomersSeries(
    range: DashboardRange,
    granularity: DashboardGranularity,
  ): Promise<Result<DashboardCustomerBucket[], RepositoryError>> {
    const rangeError = this.validateRange(range);
    if (rangeError !== null) {
      return Result.fail(rangeError);
    }
    const granularityError = this.validateGranularity(granularity);
    if (granularityError !== null) {
      return Result.fail(granularityError);
    }

    const start = range.start.toISOString();
    const end = range.end.toISOString();

    try {
      const rows = await this._prismaService.$queryRaw<
        Array<{ bucket: string; count: bigint }>
      >`
        SELECT
          to_char(
            date_trunc(${granularity}::text, "created_at" - interval '5 hours'),
            'YYYY-MM-DD'
          ) AS bucket,
          COUNT(*)::bigint AS count
        FROM "customers"
        WHERE "created_at" >= ${start}::timestamp
          AND "created_at" <= ${end}::timestamp
        GROUP BY 1
        ORDER BY 1
      `;

      return Result.ok(
        rows.map((row) => ({
          bucket: row.bucket,
          count: toNumber(row.count),
        })),
      );
    } catch (error) {
      return this.failure(error, 'Error calculando los clientes nuevos');
    }
  }

  async getStockOverview(
    threshold: number,
    limit: number,
  ): Promise<Result<DashboardStockOverview, RepositoryError>> {
    const thresholdError = this.validateThreshold(threshold);
    if (thresholdError !== null) {
      return Result.fail(thresholdError);
    }
    const limitError = this.validateLimit(limit);
    if (limitError !== null) {
      return Result.fail(limitError);
    }

    try {
      const [
        totalProducts,
        activeProducts,
        outOfStockProducts,
        lowStockProducts,
        inventoryValue,
        lowStockRows,
      ] = await Promise.all([
        this._prismaService.product.count(),
        this._prismaService.product.count({ where: { isActive: true } }),
        this._prismaService.product.count({
          where: { isActive: true, stock: 0 },
        }),
        this._prismaService.product.count({
          where: { isActive: true, stock: { gt: 0, lte: threshold } },
        }),
        this.getInventoryValue(this._prismaService),
        this._prismaService.product.findMany({
          where: { isActive: true, stock: { lte: threshold } },
          orderBy: [{ stock: 'asc' }, { name: 'asc' }],
          take: limit,
          select: {
            id: true,
            name: true,
            stock: true,
            price: true,
            category: { select: { name: true } },
          },
        }),
      ]);

      return Result.ok({
        totalProducts: toNumber(totalProducts),
        activeProducts: toNumber(activeProducts),
        outOfStockProducts: toNumber(outOfStockProducts),
        lowStockProducts: toNumber(lowStockProducts),
        inventoryValue,
        lowStock: lowStockRows.map((row) => ({
          id: row.id,
          name: row.name,
          stock: row.stock,
          price: row.price,
          categoryName: row.category.name,
        })),
      });
    } catch (error) {
      return this.failure(error, 'Error calculando el estado del inventario');
    }
  }

  async getMembershipOverview(
    range: DashboardRange,
    expiringDays: number,
  ): Promise<Result<DashboardMembershipOverview, RepositoryError>> {
    const rangeError = this.validateRange(range);
    if (rangeError !== null) {
      return Result.fail(rangeError);
    }
    const daysError = this.validateExpiringDays(expiringDays);
    if (daysError !== null) {
      return Result.fail(daysError);
    }

    const start = range.start.toISOString();
    const end = range.end.toISOString();

    try {
      const [membershipKpis, newCount, cancelledCount, plans] =
        await Promise.all([
          this.getMembershipKpis(this._prismaService, expiringDays),
          this._prismaService.membership.count({
            where: {
              createdAt: { gte: range.start, lte: range.end },
            },
          }),
          this._prismaService.membership.count({
            where: {
              status: MembershipStatus.CANCELLED,
              updatedAt: { gte: range.start, lte: range.end },
            },
          }),
          this._prismaService.$queryRaw<
            Array<{
              planId: string;
              name: string;
              planCount: bigint;
              revenue: bigint;
            }>
          >`
            SELECT
              mp."id" AS "planId",
              mp."name" AS name,
              COALESCE(SUM(sd."quantity"), 0)::bigint AS "planCount",
              COALESCE(SUM(sd."subtotal"), 0)::bigint AS revenue
            FROM "sale_details" sd
            JOIN "sales" s ON s."id" = sd."sale_id"
            JOIN "membership_plans" mp ON mp."id" = sd."plan_id"
            WHERE sd."plan_id" IS NOT NULL
              AND s."status" <> 'CANCELLED'
              AND s."created_at" >= ${start}::timestamp
              AND s."created_at" <= ${end}::timestamp
            GROUP BY mp."id", mp."name"
            ORDER BY revenue DESC, mp."name" ASC
          `,
        ]);

      const revenueByPlan: DashboardPlanRevenue[] = plans.map((row) => ({
        planId: row.planId,
        name: row.name,
        count: toNumber(row.planCount),
        revenue: toNumber(row.revenue),
      }));

      return Result.ok({
        activeCount: membershipKpis.activeCount,
        expiringSoonCount: membershipKpis.expiringSoonCount,
        newCount: toNumber(newCount),
        cancelledCount: toNumber(cancelledCount),
        revenueByPlan,
      });
    } catch (error) {
      return this.failure(error, 'Error calculando el resumen de membresías');
    }
  }

  /**
   * Membership KPIs as of today (Bogota calendar day), counted in CUSTOMERS:
   *
   * - A membership is "valid" when neither it nor its sale is CANCELLED. Same
   *   rule as `GET /memberships?activeOn` (cancelling a sale only cancels
   *   memberships still running, so the sale status is checked too).
   * - Active: `start_date <= today < end_date` (`end_date` is exclusive, the
   *   first day without access). Status ACTIVE is NOT used: between midnight
   *   and the expiration cron (or if it fails) expired rows are still ACTIVE.
   * - Expiring soon: active and `end_date <= today + days`, unless another
   *   valid membership covers the day it ends (`start_date <= end_date <
   *   later.end_date`), i.e. the customer already renewed.
   * - `valid` also keeps only rows ending after today: no result change
   *   (active rows end after today and a covering renewal ends even later),
   *   but the expired history is pruned up front.
   */
  private async getMembershipKpis(
    client: DashboardReadClient,
    expiringDays: number,
  ): Promise<{ activeCount: number; expiringSoonCount: number }> {
    const today = bogotaToday();
    const todayKey = toDateOnlyString(today);
    const expiringLimitKey = toDateOnlyString(
      new Date(today.getTime() + expiringDays * DAY_MS),
    );

    const rows = await client.$queryRaw<
      Array<{ active_count: bigint; expiring_soon_count: bigint }>
    >`
      WITH valid AS (
        SELECT m."customer_id", m."start_date", m."end_date"
        FROM "memberships" m
        JOIN "sales" s ON s."id" = m."sale_id"
        WHERE m."status" <> 'CANCELLED'
          AND s."status" <> 'CANCELLED'
          AND m."end_date" > ${todayKey}::date
      ),
      active AS (
        SELECT m."customer_id", m."end_date"
        FROM valid m
        WHERE m."start_date" <= ${todayKey}::date
          AND m."end_date" > ${todayKey}::date
      )
      SELECT
        (SELECT COUNT(DISTINCT active."customer_id") FROM active)::bigint
          AS active_count,
        (
          SELECT COUNT(DISTINCT active."customer_id")
          FROM active
          WHERE active."end_date" <= ${expiringLimitKey}::date
            AND NOT EXISTS (
              SELECT 1
              FROM valid later
              WHERE later."customer_id" = active."customer_id"
                AND later."start_date" <= active."end_date"
                AND later."end_date" > active."end_date"
            )
        )::bigint AS expiring_soon_count
    `;

    return {
      activeCount: toNumber(rows[0]?.active_count),
      expiringSoonCount: toNumber(rows[0]?.expiring_soon_count),
    };
  }

  /** Σ stock × price de los productos activos, en bigint para no desbordar. */
  private async getInventoryValue(
    client: DashboardReadClient,
  ): Promise<number> {
    const rows = await client.$queryRaw<Array<{ value: bigint }>>`
      SELECT COALESCE(SUM("stock"::bigint * "price"::bigint), 0)::bigint AS value
      FROM "products"
      WHERE "is_active" = true
    `;

    return toNumber(rows[0]?.value);
  }

  private validateRange(range: DashboardRange): RepositoryError | null {
    if (!isDashboardRangeOrdered(range)) {
      return RepositoryError.validation('El rango de fechas no es válido', {
        meta: {
          entity: DASHBOARD_ENTITY,
          field: 'startDate',
          operation: 'read',
        },
      });
    }

    return null;
  }

  private validateGranularity(
    granularity: DashboardGranularity,
  ): RepositoryError | null {
    if (
      granularity !== 'day' &&
      granularity !== 'week' &&
      granularity !== 'month'
    ) {
      return RepositoryError.validation(
        'La granularidad debe ser day, week o month',
        {
          meta: {
            entity: DASHBOARD_ENTITY,
            field: 'granularity',
            operation: 'read',
          },
        },
      );
    }

    return null;
  }

  private validateLimit(limit: number): RepositoryError | null {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      return RepositoryError.validation(
        'El límite debe ser un entero entre 1 y 100',
        {
          meta: {
            entity: DASHBOARD_ENTITY,
            field: 'limit',
            operation: 'read',
          },
        },
      );
    }

    return null;
  }

  private validateThreshold(threshold: number): RepositoryError | null {
    if (!Number.isInteger(threshold) || threshold < 0 || threshold > 10_000) {
      return RepositoryError.validation(
        'El umbral de stock debe ser un entero entre 0 y 10000',
        {
          meta: {
            entity: DASHBOARD_ENTITY,
            field: 'threshold',
            operation: 'read',
          },
        },
      );
    }

    return null;
  }

  private validateExpiringDays(days: number): RepositoryError | null {
    if (!Number.isInteger(days) || days < 1 || days > 365) {
      return RepositoryError.validation(
        'Los días para vencer deben ser un entero entre 1 y 365',
        {
          meta: {
            entity: DASHBOARD_ENTITY,
            field: 'expiringDays',
            operation: 'read',
          },
        },
      );
    }

    return null;
  }

  private validateSnapshotOptions(
    options: DashboardSnapshotOptions,
  ): RepositoryError | null {
    return (
      this.validateThreshold(options?.lowStockThreshold) ??
      this.validateExpiringDays(options?.expiringSoonDays)
    );
  }

  private failure<T>(
    error: unknown,
    fallback: string,
  ): Result<T, RepositoryError> {
    return Result.fail<T, RepositoryError>(
      mapPrismaError(error, fallback, {
        entity: DASHBOARD_ENTITY,
        operation: 'read',
      }),
    );
  }
}

function toNumber(value: number | bigint | null | undefined): number {
  return value === null || value === undefined ? 0 : Number(value);
}
