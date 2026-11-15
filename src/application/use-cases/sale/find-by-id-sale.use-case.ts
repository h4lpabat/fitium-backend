import { ApplicationError } from 'src/application/errors/application.error';
import { fromRepositoryError } from 'src/application/errors/error.mapper';
import { SaleErrorCode } from 'src/application/errors/sale-error-codes';
import { MembershipMapper } from 'src/application/mappers/membership.mapper';
import { PaymentMapper } from 'src/application/mappers/payment.mapper';
import { SaleItemMapper } from 'src/application/mappers/sale-item.mapper';
import { SaleMapper } from 'src/application/mappers/sale.mapper';
import { UnitOfWork } from 'src/application/shared/unit-of-work';
import { bogotaToday } from 'src/shared/bogota-date';
import { Result } from 'src/shared/result';
import { SaleDetailOutput } from './dtos/sale.output';
import { toSaleQueryResult } from './sale-query-result';

/**
 * Venta completa: cabecera, líneas, pagos y membresías creadas por la venta.
 * Todo se lee en la misma transacción. No escribe: el estado de las
 * membresías se mapea al efectivo de hoy (Bogotá) sin `expireOverdue`.
 */
export class FindByIdSaleUseCase {
  constructor(
    private readonly unitOfWork: UnitOfWork,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async execute(
    id: string,
  ): Promise<Result<SaleDetailOutput, ApplicationError>> {
    const today = bogotaToday(this.clock());

    const transactionResult = await this.unitOfWork.execute(
      async ({
        saleRepository,
        saleItemRepository,
        paymentRepository,
        membershipRepository,
      }) => {
        const saleResult = await saleRepository.findById(id);
        if (saleResult.isFailure()) {
          throw fromRepositoryError(saleResult.getError());
        }
        const sale = saleResult.getValue();
        if (sale === null || sale === undefined || sale.id === null) {
          throw ApplicationError.notFound(
            'Venta no encontrada',
            SaleErrorCode.NOT_FOUND,
          );
        }

        const itemsResult = await saleItemRepository.findBySaleId(sale.id);
        if (itemsResult.isFailure()) {
          throw fromRepositoryError(itemsResult.getError());
        }

        const paymentsResult = await paymentRepository.findBySaleId(sale.id);
        if (paymentsResult.isFailure()) {
          throw fromRepositoryError(paymentsResult.getError());
        }

        const membershipsResult = await membershipRepository.findAll({
          saleId: sale.id,
        });
        if (membershipsResult.isFailure()) {
          throw fromRepositoryError(membershipsResult.getError());
        }

        return {
          ...SaleMapper.toSummaryDTO(sale),
          items: itemsResult
            .getValue()
            .map((item) => SaleItemMapper.toResponseDTO(item)),
          payments: paymentsResult
            .getValue()
            .map((payment) => PaymentMapper.toResponseDTO(payment)),
          memberships: membershipsResult
            .getValue()
            .map((membership) =>
              MembershipMapper.toResponseDTO(membership, today),
            ),
        };
      },
    );

    return toSaleQueryResult(transactionResult, 'No se pudo obtener la venta');
  }
}
