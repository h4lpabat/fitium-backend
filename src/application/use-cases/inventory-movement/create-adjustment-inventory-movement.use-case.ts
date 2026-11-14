import { ApplicationError } from 'src/application/errors/application.error';
import {
  fromDomainError,
  fromRepositoryError,
} from 'src/application/errors/error.mapper';
import { InventoryErrorCode } from 'src/application/errors/inventory-error-codes';
import {
  InventoryMovement,
  InventoryMovementTypeEnum,
} from 'src/domain/entities/inventory-movement.entity';
import { Result } from 'src/shared/result';
import { CreateInventoryMovementOutput } from './dtos/create-inventory-movement.output';
import { InventoryMovementMapper } from 'src/application/mappers/inventory-movement.mapper';
import { UnitOfWork } from 'src/application/shared/unit-of-work';
import { CreateAdjustmentInventoryMovementInput } from './dtos/create-adjustment-inventory-movement.input';
import { applyStockDelta } from './apply-stock-delta';

/**
 * Ajuste de inventario como DELTA con signo: `quantity > 0` suma unidades y
 * `quantity < 0` las resta. El movimiento ADJUSTMENT registra exactamente ese
 * delta, de modo que la suma de movimientos cuadra con el stock.
 *
 * Todo ocurre en una transacción: primero la operación atómica de stock
 * (que falla con CONFLICT si el stock quedaría negativo) y luego el registro
 * del movimiento. Cualquier fallo lanza y provoca rollback.
 */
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

        // Comprobación de existencia: `decreaseStock` no distingue entre
        // "producto inexistente" y "stock insuficiente".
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

        // Pre-validación de dominio solo para entradas (tope MAX_STOCK). Para
        // salidas NO se valida contra el stock leído (puede estar obsoleto):
        // la autoridad es el UPDATE condicionado del repositorio.
        if (inventoryMovement.quantity > 0) {
          const check = product.increaseStock(inventoryMovement.quantity);

          if (check.isFailure()) {
            throw fromDomainError(check.getError());
          }
        }

        await applyStockDelta(
          productRepository,
          product.id,
          inventoryMovement.quantity,
        );

        const saved =
          await inventoryMovementRepository.create(inventoryMovement);

        if (saved.isFailure()) {
          throw fromRepositoryError(saved.getError());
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
              InventoryErrorCode.MOVEMENT_CREATE_FAILED,
              error,
            ),
      );
    }

    return Result.ok(transactionResult.getValue());
  }
}
