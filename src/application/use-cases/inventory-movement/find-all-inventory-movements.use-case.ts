import { ApplicationError } from 'src/application/errors/application.error';
import { fromRepositoryError } from 'src/application/errors/error.mapper';
import { InventoryMovementMapper } from 'src/application/mappers/inventory-movement.mapper';
import { UnitOfWork } from 'src/application/shared/unit-of-work';
import { InventoryMovementTypeEnum } from 'src/domain/entities/inventory-movement.entity';
import { Result } from 'src/shared/result';

export interface InventoryMovementSummaryOutput {
  id: string;
  productId: string;
  type: string;
  quantity: number;
  createdAt: Date | null;
}

export interface FilterInventoryMovements {
  productId?: string;
  type?: InventoryMovementTypeEnum;
  startDate?: Date;
  endDate?: Date;
}

export class FindAllInventoryMovementsUseCase {
  constructor(private readonly unitOfWork: UnitOfWork) {}

  async execute(
    input: FilterInventoryMovements = {},
  ): Promise<Result<InventoryMovementSummaryOutput[], ApplicationError>> {
    if (
      input.startDate !== undefined &&
      input.endDate !== undefined &&
      input.startDate.getTime() > input.endDate.getTime()
    ) {
      return Result.fail(
        ApplicationError.validation(
          'La fecha inicial no puede ser posterior a la fecha final.',
          'INVENTORY_MOVEMENT_INVALID_DATE_RANGE',
        ),
      );
    }

    const transactionResult = await this.unitOfWork.execute(
      async ({ inventoryMovementRepository, productRepository }) => {
        let productId = input.productId;

        if (input.productId !== undefined) {
          const productResult = await productRepository.findById(
            input.productId,
          );

          if (productResult.isFailure()) {
            throw fromRepositoryError(productResult.getError());
          }

          const product = productResult.getValue();

          if (product === null) {
            throw ApplicationError.notFound('Producto no encontrado.');
          }

          productId = product.id;
        }

        const inventoryMovementsResult =
          await inventoryMovementRepository.findAll({
            productId,
            type: input.type,
            startDate: input.startDate,
            endDate: input.endDate,
          });

        if (inventoryMovementsResult.isFailure()) {
          throw fromRepositoryError(inventoryMovementsResult.getError());
        }

        return inventoryMovementsResult
          .getValue()
          .map((inventory) =>
            InventoryMovementMapper.toResponseSummaryDTO(inventory),
          );
      },
    );

    if (transactionResult.isFailure()) {
      const error = transactionResult.getError();

      return Result.fail(
        error instanceof ApplicationError
          ? error
          : ApplicationError.internal(
              'No se pudieron obtener los movimientos de inventario',
              'INVENTORY_MOVEMENT_FIND_ALL_FAILED',
              error,
            ),
      );
    }

    return Result.ok(transactionResult.getValue());
  }
}
