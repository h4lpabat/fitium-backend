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
import { AppLogger } from 'src/application/shared/app-logger';
import { UnitOfWork } from 'src/application/shared/unit-of-work';
import { CreateAdjustmentInventoryMovementInput } from './dtos/create-adjustment-inventory-movement.input';
import { applyStockDelta } from './apply-stock-delta';

/**
 * Ajuste de inventario por STOCK OBJETIVO (conteo físico).
 *
 * El cliente envía el stock final deseado, no un delta. El caso de uso lee el
 * stock actual dentro de la transacción y calcula `delta = targetStock -
 * stockActual`; el movimiento ADJUSTMENT registra ese delta con signo, de modo
 * que la suma de movimientos sigue cuadrando con el stock.
 *
 * El stock objetivo puede ser 0 y no puede ser negativo. Si coincide con el
 * stock actual no hay movimiento que registrar y se devuelve un error de
 * validación.
 *
 * Todo ocurre en una transacción: primero la operación atómica de stock
 * (que falla con CONFLICT si el stock quedaría negativo) y luego el registro
 * del movimiento. Cualquier fallo lanza y provoca rollback.
 */
export class CreateAdjustmentInventoryMovementUseCase {
  constructor(
    private readonly unitOfWork: UnitOfWork,
    private readonly logger: AppLogger,
  ) {}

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

        // Valida el objetivo (0..MAX_STOCK) antes de calcular el delta.
        const targetProductResult = product.changeStock(input.targetStock);

        if (targetProductResult.isFailure()) {
          throw fromDomainError(targetProductResult.getError());
        }

        const delta = targetProductResult.getValue().stock - product.stock;

        if (delta === 0) {
          throw ApplicationError.validation(
            'El stock nuevo debe ser diferente al stock actual.',
            InventoryErrorCode.STOCK_UNCHANGED,
          );
        }

        const inventoryMovementResult = InventoryMovement.create({
          productId: product.id,
          quantity: delta,
          type: InventoryMovementTypeEnum.ADJUSTMENT,
          userId: user.id,
        });

        if (inventoryMovementResult.isFailure()) {
          throw fromDomainError(inventoryMovementResult.getError());
        }

        const inventoryMovement = inventoryMovementResult.getValue();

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
