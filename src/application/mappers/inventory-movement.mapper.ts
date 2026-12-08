import { InventoryMovement } from 'src/domain/entities/inventory-movement.entity';
import { CreateInventoryMovementOutput } from '../use-cases/inventory-movement/dtos/create-inventory-movement.output';
import { InventoryMovementSummaryOutput } from '../use-cases/inventory-movement/find-all-inventory-movements.use-case';

export class InventoryMovementMapper {
  static toResponseDTO(
    movement: InventoryMovement,
  ): CreateInventoryMovementOutput {
    if (!movement.isPersisted()) {
      throw new Error('El movimiento no esta registrado');
    }

    return {
      id: movement.id as string,
      productId: movement.productId,
      quantity: movement.quantity,
      type: movement.type,
      userId: movement.userId,
    };
  }

  static toResponseSummaryDTO(
    movement: InventoryMovement,
  ): InventoryMovementSummaryOutput {
    if (!movement.isPersisted()) {
      throw new Error('El movimiento no esta registrado');
    }

    return {
      id: movement.id as string,
      productId: movement.productId,
      quantity: movement.quantity,
      type: movement.type,
      createdAt: movement.createdAt,
    };
  }
}
