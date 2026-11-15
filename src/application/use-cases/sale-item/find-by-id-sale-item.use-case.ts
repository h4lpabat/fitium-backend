import { ApplicationError } from 'src/application/errors/application.error';
import { fromRepositoryError } from 'src/application/errors/error.mapper';
import { SaleItemErrorCode } from 'src/application/errors/sale-item-error-codes';
import { SaleItemMapper } from 'src/application/mappers/sale-item.mapper';
import { UnitOfWork } from 'src/application/shared/unit-of-work';
import { Result } from 'src/shared/result';
import { SaleItemOutput } from './dtos/sale-item.output';

export class FindByIdSaleItemUseCase {
  constructor(private readonly unitOfWork: UnitOfWork) {}

  async execute(id: string): Promise<Result<SaleItemOutput, ApplicationError>> {
    const transactionResult = await this.unitOfWork.execute(
      async ({ saleItemRepository }) => {
        const itemResult = await saleItemRepository.findById(id);
        if (itemResult.isFailure()) {
          throw fromRepositoryError(itemResult.getError());
        }

        const item = itemResult.getValue();
        if (item === null) {
          throw ApplicationError.notFound(
            'Línea de venta no encontrada',
            SaleItemErrorCode.NOT_FOUND,
          );
        }

        return SaleItemMapper.toResponseDTO(item);
      },
    );

    if (transactionResult.isFailure()) {
      const error = transactionResult.getError();

      return Result.fail(
        error instanceof ApplicationError
          ? error
          : ApplicationError.internal(
              'No se pudo obtener la línea de venta',
              SaleItemErrorCode.FIND_FAILED,
              error,
            ),
      );
    }

    return Result.ok(transactionResult.getValue());
  }
}
