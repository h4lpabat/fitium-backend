import {
  InventoryMovement,
  InventoryMovementTypeEnum,
} from 'src/domain/entities/inventory-movement.entity';
import { PrismaService } from 'src/prisma/prisma.service';
import { PrismaInventoryMovementRepository } from './prisma-inventory-movement.repository';

const PRODUCT_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const SALE_ID = '77777777-7777-4777-8777-777777777777';

describe('PrismaInventoryMovementRepository.create', () => {
  it('persiste saleId (movimientos SALE enlazados a su venta)', async () => {
    const create = jest.fn(async ({ data }) => ({
      id: '44444444-4444-4444-8444-444444444444',
      ...data,
      createdAt: new Date(),
      updatedAt: new Date(),
    }));
    const repository = new PrismaInventoryMovementRepository({
      inventoryMovement: { create },
    } as unknown as PrismaService);

    const movement = InventoryMovement.create({
      productId: PRODUCT_ID,
      userId: USER_ID,
      saleId: SALE_ID,
      type: InventoryMovementTypeEnum.SALE,
      quantity: -2,
    }).getValue();

    const result = await repository.create(movement);

    expect(create.mock.calls[0][0].data).toEqual({
      productId: PRODUCT_ID,
      userId: USER_ID,
      saleId: SALE_ID,
      quantity: -2,
      type: 'SALE',
    });
    expect(result.getValue().saleId).toBe(SALE_ID);
  });
});
