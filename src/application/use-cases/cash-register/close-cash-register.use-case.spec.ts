import { CashRegisterErrorCode } from 'src/application/errors/cash-register-error-codes';
import {
  UnitOfWork,
  UnitOfWorkRepositories,
} from 'src/application/shared/unit-of-work';
import {
  CashRegister,
  CashRegisterStatusEnum,
} from 'src/domain/entities/cash-register.entity';
import { RepositoryError } from 'src/domain/errors/repository.error';
import { CloseCashRegisterCommand } from 'src/domain/repositories/cash-register.repository';
import { Result } from 'src/shared/result';
import { CloseCashRegisterUseCase } from './close-cash-register.use-case';

const CASH_ID = '55555555-5555-4555-8555-555555555555';
const OPENER_ID = '22222222-2222-4222-8222-222222222222';
const CLOSER_ID = '88888888-8888-4888-8888-888888888888';

interface Row {
  status: CashRegisterStatusEnum;
  initialAmount: number;
  expectedAmount: number | null;
  countedAmount: number | null;
  closedById: string | null;
  closedAt: Date | null;
}

function toEntity(row: Row): CashRegister {
  return CashRegister.fromPersistence({
    id: CASH_ID,
    openedById: OPENER_ID,
    closedById: row.closedById,
    openedAt: new Date('2026-11-13T08:00:00Z'),
    closedAt: row.closedAt,
    initialAmount: row.initialAmount,
    expectedAmount: row.expectedAmount,
    countedAmount: row.countedAmount,
    status: row.status,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
}

/**
 * Repositorio de caja en memoria. `sumCashPayments` devuelve lo que diga el
 * test: el filtro real (CASH + venta no cancelada) vive en la consulta de
 * Prisma y se verifica en prisma-cash-register.repository.spec.ts.
 */
function setup(options: { row?: Row | null; cashSum?: number } = {}) {
  const state: { row: Row | null } = {
    row:
      options.row === undefined
        ? {
            status: CashRegisterStatusEnum.OPEN,
            initialAmount: 100_000,
            expectedAmount: null,
            countedAmount: null,
            closedById: null,
            closedAt: null,
          }
        : options.row,
  };

  const ok = <T>(v: T) => Result.ok<T, RepositoryError>(v);

  const cashRegisterRepository = {
    findById: jest.fn(async () =>
      ok(state.row === null ? null : toEntity(state.row)),
    ),
    closeIfOpen: jest.fn(async (command: CloseCashRegisterCommand) => {
      if (!state.row || state.row.status !== CashRegisterStatusEnum.OPEN) {
        return ok(false);
      }
      state.row = {
        ...state.row,
        status: CashRegisterStatusEnum.CLOSED,
        closedById: command.closedById,
        closedAt: command.closedAt,
        countedAmount: command.countedAmount,
      };
      return ok(true);
    }),
    sumCashPayments: jest.fn(async () => ok(options.cashSum ?? 0)),
    saveExpectedAmount: jest.fn(async (_id: string, expected: number) => {
      state.row = { ...(state.row as Row), expectedAmount: expected };
      return ok(toEntity(state.row));
    }),
  };

  class FakeUnitOfWork extends UnitOfWork {
    async execute<T>(
      work: (repos: UnitOfWorkRepositories) => Promise<T>,
    ): Promise<Result<T, Error>> {
      try {
        return Result.ok(
          await work({
            cashRegisterRepository,
          } as unknown as UnitOfWorkRepositories),
        );
      } catch (error) {
        return Result.fail(error as Error);
      }
    }
  }

  return {
    state,
    cashRegisterRepository,
    useCase: new CloseCashRegisterUseCase(new FakeUnitOfWork()),
  };
}

describe('CloseCashRegisterUseCase', () => {
  it('expected = inicial + efectivo; devuelve counted y difference (faltante)', async () => {
    const { useCase, state, cashRegisterRepository } = setup({
      cashSum: 250_000,
    });

    const result = await useCase.execute(CASH_ID, CLOSER_ID, {
      countedAmount: 340_000,
    });

    expect(result.isSuccess()).toBe(true);
    const out = result.getValue();
    expect(out.status).toBe(CashRegisterStatusEnum.CLOSED);
    expect(out.cashPaymentsTotal).toBe(250_000);
    expect(out.expectedAmount).toBe(350_000);
    expect(out.countedAmount).toBe(340_000);
    expect(out.difference).toBe(-10_000);
    expect(state.row?.closedById).toBe(CLOSER_ID);
    expect(cashRegisterRepository.sumCashPayments).toHaveBeenCalledWith(
      CASH_ID,
    );
  });

  it('el SUM se hace DESPUÉS del UPDATE condicional (ve las ventas que esperaban)', async () => {
    const { useCase, cashRegisterRepository } = setup({ cashSum: 0 });

    await useCase.execute(CASH_ID, CLOSER_ID, { countedAmount: 100_000 });

    const closeOrder =
      cashRegisterRepository.closeIfOpen.mock.invocationCallOrder[0];
    const sumOrder =
      cashRegisterRepository.sumCashPayments.mock.invocationCallOrder[0];
    const saveOrder =
      cashRegisterRepository.saveExpectedAmount.mock.invocationCallOrder[0];
    expect(closeOrder).toBeLessThan(sumOrder);
    expect(sumOrder).toBeLessThan(saveOrder);
  });

  it('sin ventas en efectivo: expected = inicial y difference 0', async () => {
    const { useCase } = setup({ cashSum: 0 });

    const result = await useCase.execute(CASH_ID, CLOSER_ID, {
      countedAmount: 100_000,
    });

    expect(result.getValue().expectedAmount).toBe(100_000);
    expect(result.getValue().difference).toBe(0);
  });

  it('cierre doble -> CONFLICT CASH_REGISTER_ALREADY_CLOSED', async () => {
    const { useCase, cashRegisterRepository } = setup({ cashSum: 0 });

    const first = await useCase.execute(CASH_ID, CLOSER_ID, {
      countedAmount: 100_000,
    });
    const second = await useCase.execute(CASH_ID, CLOSER_ID, {
      countedAmount: 1,
    });

    expect(first.isSuccess()).toBe(true);
    expect(second.isFailure()).toBe(true);
    expect(second.getError().kind).toBe('CONFLICT');
    expect(second.getError().code).toBe(CashRegisterErrorCode.ALREADY_CLOSED);
    expect(cashRegisterRepository.closeIfOpen).toHaveBeenCalledTimes(1);
  });

  it('cierre concurrente: la lectura la ve OPEN pero el UPDATE condicional afecta 0 filas -> CONFLICT', async () => {
    const { useCase, cashRegisterRepository } = setup({ cashSum: 0 });
    cashRegisterRepository.closeIfOpen.mockResolvedValueOnce(Result.ok(false));

    const result = await useCase.execute(CASH_ID, CLOSER_ID, {
      countedAmount: 100_000,
    });

    expect(result.getError().kind).toBe('CONFLICT');
    expect(result.getError().code).toBe(CashRegisterErrorCode.ALREADY_CLOSED);
    expect(cashRegisterRepository.sumCashPayments).not.toHaveBeenCalled();
    expect(cashRegisterRepository.saveExpectedAmount).not.toHaveBeenCalled();
  });

  it('caja inexistente -> NOT_FOUND', async () => {
    const { useCase } = setup({ row: null });

    const result = await useCase.execute(CASH_ID, CLOSER_ID, {
      countedAmount: 1,
    });

    expect(result.getError().kind).toBe('NOT_FOUND');
    expect(result.getError().code).toBe(CashRegisterErrorCode.NOT_FOUND);
  });

  it('acepta countedAmount 0 (cajón vacío) y reporta el faltante', async () => {
    const { useCase } = setup({ cashSum: 20_000 });

    const result = await useCase.execute(CASH_ID, CLOSER_ID, {
      countedAmount: 0,
    });

    expect(result.getValue().difference).toBe(-120_000);
  });
});
