import { Result } from 'src/shared/result';
import { ApplicationError } from 'src/application/errors/application.error';
import {
  fromDomainError,
  fromRepositoryError,
} from 'src/application/errors/error.mapper';
import { CashRegisterErrorCode } from 'src/application/errors/cash-register-error-codes';
import { CashRegisterMapper } from 'src/application/mappers/cash-register.mapper';
import { AppLogger } from 'src/application/shared/app-logger';
import { UnitOfWork } from 'src/application/shared/unit-of-work';
import { CloseCashRegisterInput } from './dtos/close-cash-register.input';
import { CloseCashRegisterOutput } from './dtos/close-cash-register.output';
import { logSafely } from 'src/application/shared/log-safely';

/**
 * Cierre de caja con arqueo: `expected = initialAmount + Σ pagos CASH de
 * ventas no canceladas` (calculado en SQL), `difference = counted - expected`.
 *
 * Todo ocurre en una transacción y en este orden:
 *
 * 1. Lectura + `close()` de dominio: valida la entrada y falla rápido si la
 *    caja ya estaba cerrada (no es la autoridad, solo un pre-chequeo).
 * 2. `UPDATE cash_registers SET status = 'CLOSED', ... WHERE id = $1 AND
 *    status = 'OPEN'` (cierre condicional). Es la autoridad: si afecta 0 filas
 *    otro cierre ganó -> CONFLICT. El UPDATE toma un bloqueo exclusivo de fila
 *    que choca con el `FOR SHARE` que cada venta mantiene sobre la caja hasta
 *    su commit, así que:
 *    - espera a que terminen las ventas en curso sobre esta caja;
 *    - las ventas que lleguen después esperan a este cierre y, al reevaluar
 *      la fila (READ COMMITTED), ven `status = 'CLOSED'` y fallan con
 *      CONFLICT. Ninguna venta puede colarse entre el arqueo y el cierre.
 * 3. `SUM(payments.amount)` en la BD. En READ COMMITTED cada sentencia toma
 *    una instantánea nueva, por lo que este SELECT, posterior al UPDATE, ve
 *    todas las ventas confirmadas mientras el UPDATE esperaba. (Si se hiciera
 *    el SUM antes del UPDATE, una venta podría confirmarse entre ambos y
 *    quedar fuera del esperado.) Bajo REPEATABLE READ/SERIALIZABLE esta
 *    garantía NO se cumple: la instantánea sería la del primer SELECT.
 * 4. Se escribe `expectedAmount` (la fila ya está bloqueada por nosotros).
 *
 * `expectedAmount` se persiste desde el repositorio y no con
 * `CashRegister.setExpectedAmount`: esa mutación exige estado OPEN (aquí ya
 * está CLOSED) y aplica el tope de 99.999.999 COP; una caja con más efectivo
 * esperado debe poder cerrarse igualmente (si no, el índice de caja única
 * abierta bloquearía la operación del gimnasio).
 *
 * Logs (siempre DESPUÉS de que la transacción confirme o falle):
 * - `cash_register.closed`: arqueo completo. Nivel info si cuadra y warn si
 *   `difference !== 0` (faltante o sobrante): mismo nombre de evento para que
 *   "todos los cierres" sea una sola búsqueda, y el nivel marca los que hay que
 *   revisar.
 * - `cash_register.close.rejected` (warn): caja ya cerrada o cierre
 *   concurrente que perdió (CASH_REGISTER_ALREADY_CLOSED).
 * - `cash_register.close.failed` (error): fallos 5xx (BD caída, bug), con el
 *   error original.
 * 404/400 no se registran: los cubre el log de acceso.
 */
export class CloseCashRegisterUseCase {
  constructor(
    private readonly unitOfWork: UnitOfWork,
    private readonly logger: AppLogger,
  ) {}

  async execute(
    id: string,
    closedById: string,
    input: CloseCashRegisterInput,
  ): Promise<Result<CloseCashRegisterOutput, ApplicationError>> {
    const transactionResult = await this.unitOfWork.execute(
      async ({ cashRegisterRepository }) => {
        const found = await cashRegisterRepository.findById(id);
        if (found.isFailure()) {
          throw fromRepositoryError(found.getError());
        }

        const cashRegister = found.getValue();
        if (cashRegister === null || cashRegister === undefined) {
          throw ApplicationError.notFound(
            'Caja no encontrada',
            CashRegisterErrorCode.NOT_FOUND,
          );
        }

        if (cashRegister.isClosed()) {
          throw alreadyClosed();
        }

        const closedResult = cashRegister.close({
          closedById,
          countedAmount: input.countedAmount,
        });
        if (closedResult.isFailure()) {
          throw fromDomainError(closedResult.getError());
        }
        const closed = closedResult.getValue();

        const updated = await cashRegisterRepository.closeIfOpen({
          id: cashRegister.id as string,
          closedById: closed.closedById as string,
          countedAmount: closed.countedAmount as number,
          closedAt: closed.closedAt as Date,
        });
        if (updated.isFailure()) {
          throw fromRepositoryError(updated.getError());
        }
        if (!updated.getValue()) {
          throw alreadyClosed();
        }

        const cashSum = await cashRegisterRepository.sumCashPayments(
          cashRegister.id as string,
        );
        if (cashSum.isFailure()) {
          throw fromRepositoryError(cashSum.getError());
        }

        const cashPaymentsTotal = cashSum.getValue();
        const expectedAmount = cashRegister.initialAmount + cashPaymentsTotal;

        const saved = await cashRegisterRepository.saveExpectedAmount(
          cashRegister.id as string,
          expectedAmount,
        );
        if (saved.isFailure()) {
          throw fromRepositoryError(saved.getError());
        }

        return CashRegisterMapper.toCloseResponseDTO(
          saved.getValue(),
          cashPaymentsTotal,
        );
      },
    );

    if (transactionResult.isFailure()) {
      const thrown = transactionResult.getError();
      const error =
        thrown instanceof ApplicationError
          ? thrown
          : ApplicationError.internal(
              'No se pudo cerrar la caja',
              CashRegisterErrorCode.CLOSE_FAILED,
              thrown,
            );

      this.logFailure(id, error);

      return Result.fail(error);
    }

    const output = transactionResult.getValue();

    this.logClosed(output);

    return Result.ok(output);
  }

  private logClosed(output: CloseCashRegisterOutput): void {
    const data = {
      cashRegisterId: output.id,
      initialAmount: output.initialAmount,
      cashPaymentsTotal: output.cashPaymentsTotal,
      expectedAmount: output.expectedAmount,
      countedAmount: output.countedAmount,
      difference: output.difference,
    };

    if (output.difference !== 0) {
      logSafely(this.logger, 'warn', 'cash_register.closed', () => data);
    } else {
      logSafely(this.logger, 'info', 'cash_register.closed', () => data);
    }
  }

  private logFailure(cashRegisterId: string, error: ApplicationError): void {
    if (error.code === CashRegisterErrorCode.ALREADY_CLOSED) {
      logSafely(this.logger, 'warn', 'cash_register.close.rejected', () => ({
        cashRegisterId,
        code: error.code,
      }));
      return;
    }

    if (error.kind === 'INFRASTRUCTURE' || error.kind === 'INTERNAL') {
      logSafely(this.logger, 'warn', 'cash_register.close.failed', () => ({
        cashRegisterId,
        code: error.code,
      }));
    }
  }
}

function alreadyClosed(): ApplicationError {
  return ApplicationError.conflict(
    'La caja ya está cerrada',
    CashRegisterErrorCode.ALREADY_CLOSED,
  );
}
