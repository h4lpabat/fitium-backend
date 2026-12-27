import { ApplicationError } from 'src/application/errors/application.error';
import { fromRepositoryError } from 'src/application/errors/error.mapper';
import { PaymentErrorCode } from 'src/application/errors/payment-error-codes';
import { PaymentMapper } from 'src/application/mappers/payment.mapper';
import { UnitOfWork } from 'src/application/shared/unit-of-work';
import { Result } from 'src/shared/result';
import { FindAllPaymentsInput } from './dtos/find-all-payments.input';
import { PaymentListItemOutput } from './dtos/payment.output';

export class FindAllPaymentsUseCase {
  constructor(private readonly unitOfWork: UnitOfWork) {}

  async execute(
    input: FindAllPaymentsInput = {},
  ): Promise<Result<PaymentListItemOutput[], ApplicationError>> {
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
      async ({ paymentRepository, saleRepository }) => {
        const paymentsResult = await paymentRepository.findAll({
          cashRegisterId: input.cashRegisterId,
          saleId: input.saleId,
          startDate: input.startDate,
          endDate: input.endDate,
        });
        if (paymentsResult.isFailure()) {
          throw fromRepositoryError(paymentsResult.getError());
        }

        const payments = paymentsResult.getValue();

        const saleNumbersResult = await saleRepository.findSaleNumbers(
          payments.map((payment) => payment.saleId),
        );
        if (saleNumbersResult.isFailure()) {
          throw fromRepositoryError(saleNumbersResult.getError());
        }
        const saleNumbers = saleNumbersResult.getValue();

        return payments.map((payment) => {
          const saleNumber = saleNumbers.get(payment.saleId);
          if (saleNumber === undefined) {
            // The foreign key guarantees the sale: this is corrupted data.
            throw new Error(`Payment ${payment.id} points to a missing sale`);
          }

          return { ...PaymentMapper.toResponseDTO(payment), saleNumber };
        });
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
