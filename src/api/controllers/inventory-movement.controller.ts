import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import {} from '../dtos/category/create-category.request';
import { ZodValidationPipe } from 'nestjs-zod';
import { unwrap } from '../shared/unwrap';
import { CreateInInventoryMovementUseCase } from 'src/application/use-cases/inventory-movement/create-in-inventory-movement.use-case';
import {
  CreateAdjustmentInventoryMovementRequestDto,
  CreateAdjustmentInventoryMovementSchema,
  CreateInventoryMovementRequestDto,
  CreateInventoryMovementSchema,
} from '../dtos/inventory-movement/create-inventory-movement.request';
import { CurrentUser } from '../decorators/current-user.decorator';
import { CreateAdjustmentInventoryMovementUseCase } from 'src/application/use-cases/inventory-movement/create-adjustment-inventory-movement.use-case';
import { FindAllInventoryMovementsUseCase } from 'src/application/use-cases/inventory-movement/find-all-inventory-movements.use-case';
import {
  FindAllInventoryMovementsQueryDto,
  FindAllInventoryMovementsSchema,
} from '../dtos/inventory-movement/find-all-inventory-movements.request';

@Controller('inventory-movements')
export class InventoryMovementController {
  constructor(
    private readonly createInInventoryMovementUseCase: CreateInInventoryMovementUseCase,
    private readonly createAdjustmentInventoryMovementUseCase: CreateAdjustmentInventoryMovementUseCase,
    private readonly findAllInventoryMovementsUseCase: FindAllInventoryMovementsUseCase,
  ) {}

  @Post('in')
  async in(
    @CurrentUser('sub') id: string,
    @Body(new ZodValidationPipe(CreateInventoryMovementSchema))
    request: CreateInventoryMovementRequestDto,
  ) {
    return unwrap(
      await this.createInInventoryMovementUseCase.execute(id, request),
    );
  }

  @Post('adjustment')
  async adjustment(
    @CurrentUser('sub') id: string,
    @Body(new ZodValidationPipe(CreateAdjustmentInventoryMovementSchema))
    request: CreateAdjustmentInventoryMovementRequestDto,
  ) {
    return unwrap(
      await this.createAdjustmentInventoryMovementUseCase.execute(id, request),
    );
  }

  @Get()
  async findAll(
    @Query(new ZodValidationPipe(FindAllInventoryMovementsSchema))
    query: FindAllInventoryMovementsQueryDto,
  ) {
    return unwrap(await this.findAllInventoryMovementsUseCase.execute(query));
  }
}
