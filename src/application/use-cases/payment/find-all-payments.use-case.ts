import { ApplicationError } from 'src/application/errors/application.error';
import { fromRepositoryError } from 'src/application/errors/error.mapper';
import { PaymentErrorCode } from 'src/application/errors/payment-error-codes';
import { PaymentMapper } from 'src/application/mappers/payment.mapper';
import { UnitOfWork } from 'src/application/shared/unit-of-work';
import { Result } from 'src/shared/result';
import { FindAllPaymentsInput } from './dtos/find-all-payments.input';
import { PaymentOutput } from './dtos/payment.output';

export class FindAllPaymentsUseCase {
  constructor(private readonly unitOfWork: UnitOfWork) {}

  async execute(
    input: FindAllPaymentsInput = {},
  ): Promise<Result<PaymentOutput[], ApplicationError>> {
    if (
      input.startDate !== undefined &&
      input.endDate !== undefined &&
      input.startDate.getTime() > input.endDate.getTime()
    ) {
      return Result.fail(
        ApplicationError.validation(
          'La fecha inicial no puede ser posterior a la fecha final.',
          PaymentErrorCode.INVALID_DATE_RANGE,
        ),
      );
    }

    const transactionResult = await this.unitOfWork.execute(
      async ({ paymentRepository }) => {
        const paymentsResult = await paymentRepository.findAll({
          cashRegisterId: input.cashRegisterId,
          saleId: input.saleId,
          startDate: input.startDate,
          endDate: input.endDate,
        });
        if (paymentsResult.isFailure()) {
          throw fromRepositoryError(paymentsResult.getError());
        }

        return paymentsResult
          .getValue()
          .map((payment) => PaymentMapper.toResponseDTO(payment));
      },
    );

    if (transactionResult.isFailure()) {
      const error = transactionResult.getError();

      return Result.fail(
        error instanceof ApplicationError
          ? error
          : ApplicationError.internal(
              'No se pudieron obtener los pagos',
              PaymentErrorCode.FIND_FAILED,
              error,
            ),
      );
    }

    return Result.ok(transactionResult.getValue());
  }
}
