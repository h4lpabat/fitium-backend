import { ApplicationError } from 'src/application/errors/application.error';
import { fromRepositoryError } from 'src/application/errors/error.mapper';
import { SaleItemErrorCode } from 'src/application/errors/sale-item-error-codes';
import { SaleItemMapper } from 'src/application/mappers/sale-item.mapper';
import { UnitOfWork } from 'src/application/shared/unit-of-work';
import { Result } from 'src/shared/result';
import { SaleItemOutput } from './dtos/sale-item.output';

/**
 * Detalle (líneas) de una venta, en el orden en que se registraron. Si la
 * venta no existe devuelve NOT_FOUND en lugar de una lista vacía, para
 * distinguir "venta sin líneas" de "venta inexistente".
 */
export class FindSaleItemsBySaleUseCase {
  constructor(private readonly unitOfWork: UnitOfWork) {}

  async execute(
    saleId: string,
  ): Promise<Result<SaleItemOutput[], ApplicationError>> {
    const transactionResult = await this.unitOfWork.execute(
      async ({ saleRepository, saleItemRepository }) => {
        const saleResult = await saleRepository.findById(saleId);
        if (saleResult.isFailure()) {
          throw fromRepositoryError(saleResult.getError());
        }

        const sale = saleResult.getValue();
        if (sale === null || sale.id === null) {
          throw ApplicationError.notFound(
            'Venta no encontrada',
            SaleItemErrorCode.SALE_NOT_FOUND,
          );
        }

        const itemsResult = await saleItemRepository.findBySaleId(sale.id);
        if (itemsResult.isFailure()) {
          throw fromRepositoryError(itemsResult.getError());
        }

        return itemsResult
          .getValue()
          .map((item) => SaleItemMapper.toResponseDTO(item));
      },
    );

    if (transactionResult.isFailure()) {
      const error = transactionResult.getError();

      return Result.fail(
        error instanceof ApplicationError
          ? error
          : ApplicationError.internal(
              'No se pudieron obtener las líneas de la venta',
              SaleItemErrorCode.FIND_FAILED,
              error,
            ),
      );
    }

    return Result.ok(transactionResult.getValue());
  }
}
