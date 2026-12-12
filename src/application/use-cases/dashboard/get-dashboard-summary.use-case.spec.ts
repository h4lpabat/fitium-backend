import { DashboardErrorCode } from 'src/application/errors/dashboard-error-codes';
import { RepositoryError } from 'src/domain/errors/repository.error';
import {
  DashboardBusinessSnapshot,
  DashboardPeriodTotals,
  DashboardRepository,
  DashboardSummaryData,
} from 'src/domain/repositories/dashboard.repository';
import { Result } from 'src/shared/result';
import { GetDashboardSummaryUseCase } from './get-dashboard-summary.use-case';

const CURRENT: DashboardPeriodTotals = {
  paymentsReceived: 1_200_000,
  salesTotal: 2_000_000,
  salesCount: 10,
  paidSalesCount: 7,
  pendingSalesCount: 3,
  cancelledSalesCount: 2,
  pendingBalance: 300_000,
  newCustomers: 5,
};

const PREVIOUS: DashboardPeriodTotals = {
  paymentsReceived: 1_000_000,
  salesTotal: 0,
  salesCount: 8,
  paidSalesCount: 8,
  pendingSalesCount: 0,
  cancelledSalesCount: 0,
  pendingBalance: 0,
  newCustomers: 0,
};

const SNAPSHOT: DashboardBusinessSnapshot = {
  accountsReceivable: 900_000,
  activeMemberships: 42,
  expiringSoonMemberships: 6,
  totalProducts: 120,
  activeProducts: 100,
  outOfStockProducts: 4,
  lowStockProducts: 9,
  inventoryValue: 5_500_000,
};

function setup(options?: {
  current?: DashboardPeriodTotals;
  previous?: DashboardPeriodTotals;
  failure?: RepositoryError;
}) {
  const repository = {
    getSummaryData: jest.fn().mockResolvedValue(
      options?.failure !== undefined
        ? Result.fail<DashboardSummaryData, RepositoryError>(options.failure)
        : Result.ok<DashboardSummaryData, RepositoryError>({
            current: options?.current ?? CURRENT,
            previous: options?.previous ?? PREVIOUS,
            snapshot: SNAPSHOT,
          }),
    ),
  };

  return {
    repository,
    useCase: new GetDashboardSummaryUseCase(
      repository as unknown as DashboardRepository,
    ),
  };
}

describe('GetDashboardSummaryUseCase', () => {
  it('compone los KPIs y calcula variaciones contra el periodo anterior', async () => {
    const { useCase } = setup();

    const result = await useCase.execute({});

    expect(result.isSuccess()).toBe(true);
    const summary = result.getValue();

    expect(summary.revenue).toEqual({
      paymentsReceived: 1_200_000,
      salesTotal: 2_000_000,
      pendingBalance: 300_000,
      previousPaymentsReceived: 1_000_000,
      previousSalesTotal: 0,
      paymentsReceivedChangePct: 20,
      salesTotalChangePct: null,
    });
    expect(summary.sales).toMatchObject({
      count: 10,
      paidCount: 7,
      pendingCount: 3,
      cancelledCount: 2,
      averageTicket: 200_000,
      previousCount: 8,
      countChangePct: 25,
    });
    expect(summary.customers).toEqual({
      newCount: 5,
      previousNewCount: 0,
      newCountChangePct: null,
    });
    expect(summary.accountsReceivable).toBe(900_000);
    expect(summary.memberships).toEqual({
      activeCount: 42,
      expiringSoonCount: 6,
    });
    expect(summary.stock).toEqual({
      totalProducts: 120,
      activeProducts: 100,
      outOfStockCount: 4,
      lowStockCount: 9,
      inventoryValue: 5_500_000,
      lowStockThreshold: 5,
    });
  });

  it('redondea el ticket promedio a pesos enteros', async () => {
    const { useCase } = setup({
      current: { ...CURRENT, salesTotal: 100, salesCount: 3 },
    });

    const summary = (await useCase.execute({})).getValue();

    expect(summary.sales.averageTicket).toBe(33);
  });

  it('vale 0 el ticket promedio si no hubo ventas', async () => {
    const { useCase } = setup({
      current: { ...CURRENT, salesTotal: 0, salesCount: 0 },
    });

    const summary = (await useCase.execute({})).getValue();

    expect(summary.sales.averageTicket).toBe(0);
  });

  it('propaga un fallo del repositorio como error de aplicación', async () => {
    const { useCase } = setup({ failure: RepositoryError.unavailable() });

    const result = await useCase.execute({});

    expect(result.isFailure()).toBe(true);
    expect(result.getError().kind).toBe('INFRASTRUCTURE');
  });

  it('rango invertido -> 400 con DASHBOARD_INVALID_RANGE sin consultar', async () => {
    const { useCase, repository } = setup();

    const result = await useCase.execute({
      startDate: new Date('2026-12-02T05:00:00.000Z'),
      endDate: new Date('2026-12-01T05:00:00.000Z'),
    });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().code).toBe(DashboardErrorCode.INVALID_RANGE);
    expect(repository.getSummaryData).not.toHaveBeenCalled();
  });

  it('reads current period, previous period and snapshot in ONE repository call (one consistent snapshot)', async () => {
    const { useCase, repository } = setup();

    await useCase.execute({
      startDate: new Date('2026-11-01T05:00:00.000Z'),
      endDate: new Date('2026-12-01T04:59:59.999Z'),
    });

    expect(repository.getSummaryData).toHaveBeenCalledTimes(1);
    expect(repository.getSummaryData).toHaveBeenCalledWith(
      {
        start: new Date('2026-11-01T05:00:00.000Z'),
        end: new Date('2026-12-01T04:59:59.999Z'),
      },
      // Same 30-day length, ending 1 ms before the current period.
      {
        start: new Date('2026-10-02T05:00:00.000Z'),
        end: new Date('2026-11-01T04:59:59.999Z'),
      },
      { lowStockThreshold: 5, expiringSoonDays: 7 },
    );
  });
});
