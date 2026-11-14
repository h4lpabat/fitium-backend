import { Module } from '@nestjs/common';
import { CreateInInventoryMovementUseCase } from 'src/application/use-cases/inventory-movement/create-in-inventory-movement.use-case';
import { UnitOfWork } from 'src/application/shared/unit-of-work';
import { PrismaModule } from 'src/prisma/prisma.module';
import { InventoryMovementController } from '../controllers/inventory-movement.controller';
import { CreateAdjustmentInventoryMovementUseCase } from 'src/application/use-cases/inventory-movement/create-adjustment-inventory-movement.use-case copy';
import { FindAllInventoryMovementsUseCase } from 'src/application/use-cases/inventory-movement/find-all-inventory-movements.use-case';

@Module({
  imports: [PrismaModule],
  providers: [
    {
      provide: CreateInInventoryMovementUseCase,
      useFactory: (unitOfWork: UnitOfWork) =>
        new CreateInInventoryMovementUseCase(unitOfWork),
      inject: [UnitOfWork],
    },
    {
      provide: CreateAdjustmentInventoryMovementUseCase,
      useFactory: (unitOfWork: UnitOfWork) =>
        new CreateAdjustmentInventoryMovementUseCase(unitOfWork),
      inject: [UnitOfWork],
    },
    {
      provide: FindAllInventoryMovementsUseCase,
      useFactory: (unitOfWork: UnitOfWork) =>
        new FindAllInventoryMovementsUseCase(unitOfWork),
      inject: [UnitOfWork],
    },
  ],
  controllers: [InventoryMovementController],
  exports: [],
})
export class InventoryMovementModule {}
