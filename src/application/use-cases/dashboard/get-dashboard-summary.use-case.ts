import { ApplicationError } from 'src/application/errors/application.error';
import { fromRepositoryError } from 'src/application/errors/error.mapper';
import { DashboardRepository } from 'src/domain/repositories/dashboard.repository';
import { previousDashboardRange } from 'src/shared/dashboard-period';
import { Result } from 'src/shared/result';
import {
  DEFAULT_EXPIRING_SOON_DAYS,
  DEFAULT_LOW_STOCK_THRESHOLD,
} from './dashboard.constants';
import {
  DashboardRangeInput,
  percentChange,
  periodOutput,
  resolveRange,
} from './dashboard-range';
import { DashboardSummaryOutput } from './dtos/dashboard-summary.output';

/**
 * KPIs principales del negocio para un periodo (por defecto, últimos 30 días):
 * dinero cobrado/facturado, ventas, clientes nuevos, cartera pendiente,
 * membresías y stock. Incluye la variación frente al periodo anterior.
 */
export class GetDashboardSummaryUseCase {
  constructor(private readonly _repository: DashboardRepository) {}

  async execute(
    input: DashboardRangeInput,
  ): Promise<Result<DashboardSummaryOutput, ApplicationError>> {
    const rangeResult = resolveRange(input);
    if (rangeResult.isFailure()) {
      return Result.fail(rangeResult.getError());
    }
    const range = rangeResult.getValue();
    const previousRange = previousDashboardRange(range);

    const [currentResult, previousResult, snapshotResult] = await Promise.all([
      this._repository.getPeriodTotals(range),
      this._repository.getPeriodTotals(previousRange),
      this._repository.getBusinessSnapshot({
        lowStockThreshold: DEFAULT_LOW_STOCK_THRESHOLD,
        expiringSoonDays: DEFAULT_EXPIRING_SOON_DAYS,
      }),
    ]);

    if (currentResult.isFailure()) {
      return Result.fail(fromRepositoryError(currentResult.getError()));
    }
    if (previousResult.isFailure()) {
      return Result.fail(fromRepositoryError(previousResult.getError()));
    }
    if (snapshotResult.isFailure()) {
      return Result.fail(fromRepositoryError(snapshotResult.getError()));
    }

    const current = currentResult.getValue();
    const previous = previousResult.getValue();
    const snapshot = snapshotResult.getValue();
    const averageTicket =
      current.salesCount > 0
        ? Math.round(current.salesTotal / current.salesCount)
        : 0;

    return Result.ok({
      period: periodOutput(range),
      previousPeriod: periodOutput(previousRange),
      revenue: {
        paymentsReceived: current.paymentsReceived,
        salesTotal: current.salesTotal,
        pendingBalance: current.pendingBalance,
        previousPaymentsReceived: previous.paymentsReceived,
        previousSalesTotal: previous.salesTotal,
        paymentsReceivedChangePct: percentChange(
          current.paymentsReceived,
          previous.paymentsReceived,
        ),
        salesTotalChangePct: percentChange(
          current.salesTotal,
          previous.salesTotal,
        ),
      },
      sales: {
        count: current.salesCount,
        paidCount: current.paidSalesCount,
        pendingCount: current.pendingSalesCount,
        cancelledCount: current.cancelledSalesCount,
        averageTicket,
        previousCount: previous.salesCount,
        countChangePct: percentChange(current.salesCount, previous.salesCount),
      },
      customers: {
        newCount: current.newCustomers,
        previousNewCount: previous.newCustomers,
        newCountChangePct: percentChange(
          current.newCustomers,
          previous.newCustomers,
        ),
      },
      accountsReceivable: snapshot.accountsReceivable,
      memberships: {
        activeCount: snapshot.activeMemberships,
        expiringSoonCount: snapshot.expiringSoonMemberships,
      },
      stock: {
        totalProducts: snapshot.totalProducts,
        activeProducts: snapshot.activeProducts,
        outOfStockCount: snapshot.outOfStockProducts,
        lowStockCount: snapshot.lowStockProducts,
        inventoryValue: snapshot.inventoryValue,
        lowStockThreshold: DEFAULT_LOW_STOCK_THRESHOLD,
      },
    });
  }
}
