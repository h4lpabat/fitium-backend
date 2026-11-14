import { Result } from 'src/shared/result';
import { RepositoryError } from '../errors/repository.error';
import {
  InventoryMovement,
  InventoryMovementTypeEnum,
} from '../entities/inventory-movement.entity';

export interface InventoryMovementFilters {
  productId?: string;
  type?: InventoryMovementTypeEnum;
  startDate?: Date;
  endDate?: Date;
}

export interface InventoryMovementRepository {
  create(
    movement: InventoryMovement,
  ): Promise<Result<InventoryMovement, RepositoryError>>;
  update(
    movement: InventoryMovement,
  ): Promise<Result<InventoryMovement, RepositoryError>>;
  findAll(
    filters?: InventoryMovementFilters,
  ): Promise<Result<InventoryMovement[], RepositoryError>>;
  findById(
    id: string,
  ): Promise<Result<InventoryMovement | null, RepositoryError>>;
}
