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
import { CreateInInventoryMovementInput } from './dtos/create-in-inventory-movement.input';
import { CreateInventoryMovementOutput } from './dtos/create-inventory-movement.output';
import { InventoryMovementMapper } from 'src/application/mappers/inventory-movement.mapper';
import { AppLogger } from 'src/application/shared/app-logger';
import { UnitOfWork } from 'src/application/shared/unit-of-work';
import { applyStockDelta } from './apply-stock-delta';
import { logSafely } from 'src/application/shared/log-safely';

/**
 * Entrada de inventario (compra, reposición). Suma `quantity` al stock con
 * un UPDATE atómico y registra el movimiento IN en la misma transacción.
 *
 * Logs (después de confirmar o fallar la transacción):
 * - `inventory.stock_in.registered` (info). `observedStock` es el stock leído
 *   dentro de la transacción ANTES del UPDATE (sin bloqueo de fila) y
 *   `expectedStockAfter = observedStock + quantity`: si otra operación cambió
 *   el stock entre la lectura y el UPDATE, el stock final real puede diferir.
 *   Por eso no se llaman `stockBefore/stockAfter`.
 * - `inventory.stock_in.failed` (error) en fallos 5xx, con el error original.
 * 400/404 no se registran (los cubre el log de acceso).
 */
export class CreateInInventoryMovementUseCase {
  constructor(
    private readonly unitOfWork: UnitOfWork,
    private readonly logger: AppLogger,
  ) {}

  async execute(
    userId: string,
    input: CreateInInventoryMovementInput,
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
          type: InventoryMovementTypeEnum.IN,
          userId: user.id,
        });

        if (inventoryMovementResult.isFailure()) {
          throw fromDomainError(inventoryMovementResult.getError());
        }

        const inventoryMovement = inventoryMovementResult.getValue();

        // Validación de dominio (cantidad > 0, tope MAX_STOCK). La entidad
        // resultante se descarta: la escritura real es el UPDATE atómico.
        const check = product.increaseStock(inventoryMovement.quantity);

        if (check.isFailure()) {
          throw fromDomainError(check.getError());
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

        return {
          output: InventoryMovementMapper.toResponseDTO(saved.getValue()),
          observedStock: product.stock,
        };
      },
    );

    if (transactionResult.isFailure()) {
      const thrown = transactionResult.getError();
      const error =
        thrown instanceof ApplicationError
          ? thrown
          : ApplicationError.internal(
              'No se pudo registrar el movimiento de inventario',
              InventoryErrorCode.MOVEMENT_CREATE_FAILED,
              thrown,
            );

      if (error.kind === 'INFRASTRUCTURE' || error.kind === 'INTERNAL') {
        logSafely(this.logger, 'warn', 'inventory.stock_in.failed', () => ({
          productId: input.productId,
          quantity: input.quantity,
          code: error.code,
        }));
      }

      return Result.fail(error);
    }

    const { output, observedStock } = transactionResult.getValue();

    logSafely(this.logger, 'info', 'inventory.stock_in.registered', () => ({
      movementId: output.id,
      productId: output.productId,
      quantity: output.quantity,
      observedStock,
      expectedStockAfter: observedStock + output.quantity,
    }));

    return Result.ok(output);
  }
}
