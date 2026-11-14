import { ApplicationError } from 'src/application/errors/application.error';
import {
  fromDomainError,
  fromRepositoryError,
} from 'src/application/errors/error.mapper';
import {
  InventoryMovement,
  InventoryMovementTypeEnum,
} from 'src/domain/entities/inventory-movement.entity';
import { Result } from 'src/shared/result';
import { CreateInventoryMovementOutput } from './dtos/create-inventory-movement.output';
import { InventoryMovementMapper } from 'src/application/mappers/inventory-movement.mapper';
import { UnitOfWork } from 'src/application/shared/unit-of-work';
import { CreateAdjustmentInventoryMovementInput } from './dtos/create-adjustment-inventory-movement.input';

export class CreateAdjustmentInventoryMovementUseCase {
  constructor(private readonly unitOfWork: UnitOfWork) {}

  async execute(
    userId: string,
    input: CreateAdjustmentInventoryMovementInput,
  ): Promise<Result<CreateInventoryMovementOutput, ApplicationError>> {
    const transactionResult = await this.unitOfWork.execute(
      async ({
        inventoryMovementRepository,
        productRepository,
        userRepository,
      }) => {
        const userResult = await userRepository.findById(userId);

        if (userResult.isFailure()) {
          throw fromRepositoryError(userResult.getError());
        }

        const user = userResult.getValue();

        if (user === null) {
          throw ApplicationError.notFound('Usuario no encontrado.');
        }

        const productResult = await productRepository.findById(input.productId);

        if (productResult.isFailure()) {
          throw fromRepositoryError(productResult.getError());
        }

        const product = productResult.getValue();

        if (product === null) {
          throw ApplicationError.notFound('Producto no encontrado.');
        }

        const inventoryMovementResult = InventoryMovement.create({
          productId: product.id,
          quantity: input.quantity,
          type: InventoryMovementTypeEnum.ADJUSTMENT,
          userId: user.id,
        });

        if (inventoryMovementResult.isFailure()) {
          throw fromDomainError(inventoryMovementResult.getError());
        }

        const inventoryMovement = inventoryMovementResult.getValue();

        const updateStockResult = product.changeStock(
          inventoryMovement.quantity,
        );

        if (updateStockResult.isFailure()) {
          throw fromDomainError(updateStockResult.getError());
        }

        const updateProduct = updateStockResult.getValue();

        const saved =
          await inventoryMovementRepository.create(inventoryMovement);

        if (saved.isFailure()) {
          throw fromRepositoryError(saved.getError());
        }

        const saveProduct = await productRepository.update(updateProduct);

        if (saveProduct.isFailure()) {
          throw fromRepositoryError(saveProduct.getError());
        }

        return InventoryMovementMapper.toResponseDTO(saved.getValue());
      },
    );

    if (transactionResult.isFailure()) {
      const error = transactionResult.getError();

      return Result.fail(
        error instanceof ApplicationError
          ? error
          : ApplicationError.internal(
              'No se pudo registrar el movimiento de inventario',
              'INVENTORY_MOVEMENT_CREATE_FAILED',
              error,
            ),
      );
    }

    return Result.ok(transactionResult.getValue());
  }
}
