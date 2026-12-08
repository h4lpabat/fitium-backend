import {
  InventoryMovement,
  InventoryMovementTypeEnum,
} from 'src/domain/entities/inventory-movement.entity';
import { InventoryMovementMapper } from './inventory-movement.mapper';

const MOVEMENT_ID = '44444444-4444-4444-8444-444444444444';
const PRODUCT_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const CREATED_AT = new Date('2026-03-15T14:30:00.000Z');

describe('InventoryMovementMapper.toResponseSummaryDTO', () => {
  it('includes the movement creation date', () => {
    const movement = InventoryMovement.fromPersistence({
      id: MOVEMENT_ID,
      productId: PRODUCT_ID,
      userId: USER_ID,
      saleId: null,
      type: InventoryMovementTypeEnum.IN,
      quantity: 5,
      createdAt: CREATED_AT,
      updatedAt: CREATED_AT,
    });

    expect(InventoryMovementMapper.toResponseSummaryDTO(movement)).toEqual({
      id: MOVEMENT_ID,
      productId: PRODUCT_ID,
      quantity: 5,
      type: 'IN',
      createdAt: CREATED_AT,
    });
  });
});
