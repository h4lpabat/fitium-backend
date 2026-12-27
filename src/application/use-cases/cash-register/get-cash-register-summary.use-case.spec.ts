import { CashRegisterErrorCode } from 'src/application/errors/cash-register-error-codes';
import {
  CashRegister,
  CashRegisterStatusEnum,
} from 'src/domain/entities/cash-register.entity';
import { RepositoryError } from 'src/domain/errors/repository.error';
import {
  CashRegisterRepository,
  CashRegisterSummaryTotals,
} from 'src/domain/repositories/cash-register.repository';
import { Result } from 'src/shared/result';
import { GetCashRegisterSummaryUseCase } from './get-cash-register-summary.use-case';

const CASH_ID = '55555555-5555-4555-8555-555555555555';

function entity(closed: boolean): CashRegister {
  return CashRegister.fromPersistence({
    id: CASH_ID,
    registerNumber: 12,
    openedById: '22222222-2222-4222-8222-222222222222',
    closedById: closed ? '88888888-8888-4888-8888-888888888888' : null,
    openedAt: new Date('2026-11-13T08:00:00Z'),
    closedAt: closed ? new Date('2026-11-13T20:00:00Z') : null,
    initialAmount: 100_000,
    expectedAmount: closed ? 220_000 : null,
    countedAmount: closed ? 210_000 : null,
    status: closed ? CashRegisterStatusEnum.CLOSED : CashRegisterStatusEnum.OPEN,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
}

const TOTALS: CashRegisterSummaryTotals = {
  paymentsByMethod: { CASH: 120_000, CARD: 30_000, TRANSFER: 50_000 },
  salesCount: 5,
  cancelledSalesCount: 1,
  pendingBalanceTotal: 70_000,
};

function setup(found: CashRegister | null) {
  const repo = {
    findById: jest.fn(async () =>
      Result.ok<CashRegister | null, RepositoryError>(found),
    ),
    findOpen: jest.fn(async () =>
      Result.ok<CashRegister | null, RepositoryError>(found),
    ),
    getSummaryTotals: jest.fn(async () =>
      Result.ok<CashRegisterSummaryTotals, RepositoryError>(TOTALS),
    ),
  };
  return {
    repo,
    useCase: new GetCashRegisterSummaryUseCase(
      repo as unknown as CashRegisterRepository,
    ),
  };
}

describe('GetCashRegisterSummaryUseCase', () => {
  it('caja abierta: expectedCashNow = inicial + CASH; sin datos de cierre', async () => {
    const { useCase, repo } = setup(entity(false));

    const result = await useCase.execute(CASH_ID);

    expect(repo.getSummaryTotals).toHaveBeenCalledWith(CASH_ID);
    expect(result.getValue()).toMatchObject({
      id: CASH_ID,
      registerNumber: 12,
      status: CashRegisterStatusEnum.OPEN,
      initialAmount: 100_000,
      paymentsByMethod: { CASH: 120_000, CARD: 30_000, TRANSFER: 50_000 },
      expectedCashNow: 220_000,
      expectedAmount: null,
      countedAmount: null,
      difference: null,
      salesCount: 5,
      cancelledSalesCount: 1,
      pendingBalanceTotal: 70_000,
    });
  });

  it('caja cerrada: devuelve expected/counted guardados y la diferencia', async () => {
    const { useCase } = setup(entity(true));

    const value = (await useCase.execute(CASH_ID)).getValue();

    expect(value.expectedAmount).toBe(220_000);
    expect(value.countedAmount).toBe(210_000);
    expect(value.difference).toBe(-10_000);
  });

  it('caja inexistente -> 404 CASH_REGISTER_NOT_FOUND sin agregar', async () => {
    const { useCase, repo } = setup(null);

    const result = await useCase.execute(CASH_ID);

    expect(result.isFailure()).toBe(true);
    expect(result.getError().code).toBe(CashRegisterErrorCode.NOT_FOUND);
    expect(repo.getSummaryTotals).not.toHaveBeenCalled();
  });

  it('executeOpen usa findOpen; sin caja abierta -> NOT_FOUND', async () => {
    const { useCase, repo } = setup(null);

    const result = await useCase.executeOpen();

    expect(repo.findOpen).toHaveBeenCalled();
    expect(result.getError().code).toBe(CashRegisterErrorCode.NOT_FOUND);
  });

  it('fallo al agregar -> error de repositorio propagado', async () => {
    const { useCase, repo } = setup(entity(false));
    repo.getSummaryTotals.mockResolvedValueOnce(
      Result.fail<CashRegisterSummaryTotals, RepositoryError>(
        RepositoryError.unavailable(),
      ),
    );

    const result = await useCase.execute(CASH_ID);

    expect(result.isFailure()).toBe(true);
  });
});
