import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { CreateCustomerUseCase } from 'src/application/use-cases/customer/create-customer.use-case';
import { FindAllCustomersUseCase } from 'src/application/use-cases/customer/find-all-customers.use-case';
import {
  CreateCustomerRequestDto,
  CreateCustomerSchema,
} from '../dtos/customer/create-customer.request';
import { FindByIdCustomerUseCase } from 'src/application/use-cases/customer/find-by-id-customer.use-case';
import { UpdateCustomerUseCase } from 'src/application/use-cases/customer/update-customer.use-case';
import {
  UpdateCustomerRequestDto,
  UpdateCustomerSchema,
} from '../dtos/customer/update-customer.request';
import {
  ChangeCustomerStatusRequestDto,
  ChangeCustomerStatusSchema,
} from '../dtos/customer/change-customer-status.request';
import { IdParamSchema } from '../dtos/shared/id';
import { ChangeStatusCustomerUseCase } from 'src/application/use-cases/customer/change-status-customer.use-case';
import { GetCustomerHistoryUseCase } from 'src/application/use-cases/customer/get-customer-history.use-case';
import { ZodValidationPipe } from 'nestjs-zod';
import { unwrap } from '../shared/unwrap';

@Controller('customers')
export class CustomerController {
  constructor(
    private readonly createCustomerUseCase: CreateCustomerUseCase,
    private readonly updateCustomerUseCase: UpdateCustomerUseCase,
    private readonly changeStatusCustomerUseCase: ChangeStatusCustomerUseCase,
    private readonly findAllCustomerUseCase: FindAllCustomersUseCase,
    private readonly findByIdCustomerUseCase: FindByIdCustomerUseCase,
    private readonly getCustomerHistoryUseCase: GetCustomerHistoryUseCase,
  ) {}

  @Post()
  async create(
    @Body(new ZodValidationPipe(CreateCustomerSchema))
    request: CreateCustomerRequestDto,
  ) {
    return unwrap(await this.createCustomerUseCase.execute(request));
  }

  @Get(':id/history')
  async findHistory(
    @Param('id', new ZodValidationPipe(IdParamSchema)) id: string,
  ) {
    return unwrap(await this.getCustomerHistoryUseCase.execute(id));
  }

  @Get(':id')
  async findById(
    @Param('id', new ZodValidationPipe(IdParamSchema)) id: string,
  ) {
    return unwrap(await this.findByIdCustomerUseCase.execute(id));
  }

  @Patch('change-status/:id')
  async changeStatus(
    @Param('id', new ZodValidationPipe(IdParamSchema)) id: string,
    @Body(new ZodValidationPipe(ChangeCustomerStatusSchema))
    request?: ChangeCustomerStatusRequestDto,
  ) {
    return unwrap(
      await this.changeStatusCustomerUseCase.execute(id, {
        status: request?.status,
      }),
    );
  }

  @Patch(':id')
  async update(
    @Param('id', new ZodValidationPipe(IdParamSchema)) id: string,
    @Body(new ZodValidationPipe(UpdateCustomerSchema))
    request: UpdateCustomerRequestDto,
  ) {
    return unwrap(await this.updateCustomerUseCase.execute(id, request));
  }

  @Get()
  async findAll() {
    return unwrap(await this.findAllCustomerUseCase.execute());
  }
}
