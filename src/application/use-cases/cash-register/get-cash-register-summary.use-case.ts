import { ApplicationError } from 'src/application/errors/application.error';
import { CashRegisterErrorCode } from 'src/application/errors/cash-register-error-codes';
import { fromRepositoryError } from 'src/application/errors/error.mapper';
import { CashRegister } from 'src/domain/entities/cash-register.entity';
import { RepositoryError } from 'src/domain/errors/repository.error';
import { CashRegisterRepository } from 'src/domain/repositories/cash-register.repository';
import { Result } from 'src/shared/result';
import { CashRegisterSummaryOutput } from './dtos/cash-register-summary.output';

/**
 * Resumen de una caja (abierta o cerrada): pagos por método, efectivo
 * esperado ahora, conteo de ventas y saldo pendiente. Solo lectura: los
 * totales se agregan en SQL en el repositorio, con el mismo filtro de "venta
 * no cancelada" que usa el cierre.
 */
export class GetCashRegisterSummaryUseCase {
  constructor(
    private readonly _cashRegisterRepository: CashRegisterRepository,
  ) {}

  /** Resumen de la caja `id`. 404 si no existe. */
  async execute(
    id: string,
  ): Promise<Result<CashRegisterSummaryOutput, ApplicationError>> {
    return this.summarize(await this._cashRegisterRepository.findById(id));
  }

  /** Resumen de la caja abierta. 404 si no hay ninguna abierta. */
  async executeOpen(): Promise<
    Result<CashRegisterSummaryOutput, ApplicationError>
  > {
    return this.summarize(await this._cashRegisterRepository.findOpen());
  }

  private async summarize(
    found: Result<CashRegister | null, RepositoryError>,
  ): Promise<Result<CashRegisterSummaryOutput, ApplicationError>> {
    if (found.isFailure()) {
      return Result.fail(fromRepositoryError(found.getError()));
    }

    const cashRegister = found.getValue();
    if (
      cashRegister === null ||
      cashRegister === undefined ||
      !cashRegister.isPersisted()
    ) {
      return Result.fail(
        ApplicationError.notFound(
          'Caja no encontrada',
          CashRegisterErrorCode.NOT_FOUND,
        ),
      );
    }

    const totalsResult = await this._cashRegisterRepository.getSummaryTotals(
      cashRegister.id as string,
    );
    if (totalsResult.isFailure()) {
      return Result.fail(fromRepositoryError(totalsResult.getError()));
    }
    const totals = totalsResult.getValue();

    return Result.ok({
      id: cashRegister.id as string,
      registerNumber: cashRegister.registerNumber as number,
      status: cashRegister.status,
      openedAt: cashRegister.openedAt,
      closedAt: cashRegister.closedAt,
      initialAmount: cashRegister.initialAmount,
      paymentsByMethod: { ...totals.paymentsByMethod },
      expectedCashNow:
        cashRegister.initialAmount + totals.paymentsByMethod.CASH,
      expectedAmount: cashRegister.expectedAmount,
      countedAmount: cashRegister.countedAmount,
      difference: cashRegister.difference,
      salesCount: totals.salesCount,
      cancelledSalesCount: totals.cancelledSalesCount,
      pendingBalanceTotal: totals.pendingBalanceTotal,
    });
  }
}
