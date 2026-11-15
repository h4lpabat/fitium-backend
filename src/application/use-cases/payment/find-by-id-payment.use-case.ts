import { ApplicationError } from 'src/application/errors/application.error';
import { fromRepositoryError } from 'src/application/errors/error.mapper';
import { PaymentErrorCode } from 'src/application/errors/payment-error-codes';
import { PaymentMapper } from 'src/application/mappers/payment.mapper';
import { UnitOfWork } from 'src/application/shared/unit-of-work';
import { Result } from 'src/shared/result';
import { PaymentOutput } from './dtos/payment.output';

export class FindByIdPaymentUseCase {
  constructor(private readonly unitOfWork: UnitOfWork) {}

  async execute(id: string): Promise<Result<PaymentOutput, ApplicationError>> {
    const transactionResult = await this.unitOfWork.execute(
      async ({ paymentRepository }) => {
        const paymentResult = await paymentRepository.findById(id);
        if (paymentResult.isFailure()) {
          throw fromRepositoryError(paymentResult.getError());
        }

        const payment = paymentResult.getValue();
        if (payment === null) {
          throw ApplicationError.notFound(
            'Pago no encontrado',
            PaymentErrorCode.NOT_FOUND,
          );
        }

        return PaymentMapper.toResponseDTO(payment);
      },
    );

    if (transactionResult.isFailure()) {
      const error = transactionResult.getError();

      return Result.fail(
        error instanceof ApplicationError
          ? error
          : ApplicationError.internal(
              'No se pudo obtener el pago',
              PaymentErrorCode.FIND_FAILED,
              error,
            ),
      );
    }

    return Result.ok(transactionResult.getValue());
  }
}
