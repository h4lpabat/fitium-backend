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

/**
 * Entrada de inventario (compra, reposición). Suma `quantity` al stock con
 * un UPDATE atómico y registra el movimiento IN en la misma transacción.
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
