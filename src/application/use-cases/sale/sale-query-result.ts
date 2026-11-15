import { ApplicationError } from 'src/application/errors/application.error';
import { SaleErrorCode } from 'src/application/errors/sale-error-codes';
import { Result } from 'src/shared/result';

/**
 * Traduce el resultado de la transacción de una consulta de ventas: un
 * `ApplicationError` lanzado a propósito se conserva; cualquier otro error
 * (un bug) sale como 500 `SALE_FIND_FAILED`.
 */
export function toSaleQueryResult<T>(
  transactionResult: Result<T, Error>,
  message: string,
): Result<T, ApplicationError> {
  if (transactionResult.isFailure()) {
    const error = transactionResult.getError();

    return Result.fail(
      error instanceof ApplicationError
        ? error
        : ApplicationError.internal(message, SaleErrorCode.FIND_FAILED, error),
    );
  }

  return Result.ok(transactionResult.getValue());
}
