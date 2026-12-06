import { ApplicationError } from 'src/application/errors/application.error';
import { fromRepositoryError } from 'src/application/errors/error.mapper';
import { PaymentErrorCode } from 'src/application/errors/payment-error-codes';
import { PaymentMapper } from 'src/application/mappers/payment.mapper';
import { UnitOfWork } from 'src/application/shared/unit-of-work';
import { Result } from 'src/shared/result';
import { PaymentOutput } from './dtos/payment.output';

/**
 * Historial de pagos de una venta (orden cronológico). Si la venta no existe
 * devuelve NOT_FOUND en lugar de una lista vacía, para distinguir "venta sin
 * abonos" de "venta inexistente".
 */
export class FindPaymentsBySaleUseCase {
  constructor(private readonly unitOfWork: UnitOfWork) {}

  async execute(
    saleId: string,
  ): Promise<Result<PaymentOutput[], ApplicationError>> {
    const transactionResult = await this.unitOfWork.execute(
      async ({ saleRepository, paymentRepository }) => {
        const saleResult = await saleRepository.findById(saleId);
        if (saleResult.isFailure()) {
          throw fromRepositoryError(saleResult.getError());
        }

        const sale = saleResult.getValue();
        if (sale === null || sale.id === null) {
          throw ApplicationError.notFound(
            'Venta no encontrada',
            PaymentErrorCode.SALE_NOT_FOUND,
          );
        }

        const paymentsResult = await paymentRepository.findBySaleId(sale.id);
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
              'No se pudieron obtener los pagos de la venta',
              PaymentErrorCode.FIND_FAILED,
              error,
            ),
      );
    }

    return Result.ok(transactionResult.getValue());
  }
}
