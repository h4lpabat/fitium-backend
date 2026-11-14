import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { CreateCustomerUseCase } from 'src/application/use-cases/customer/create-customer.use-case';
import { FindAllCustomersUseCase } from 'src/application/use-cases/customer/find-all-customers.use-case';
import {
  CreateCustomerRequestDto,
  CreateCustomerSchema,
} from '../dtos/create-customer.request';
import { FindByIdCustomerUseCase } from 'src/application/use-cases/customer/find-by-id-customer.use-case';
import { UpdateCustomerUseCase } from 'src/application/use-cases/customer/update-customer.use-case';
import { UpdateCustomerRequestDto } from '../dtos/update-customer.request';
import { ChangeStatusCustomerUseCase } from 'src/application/use-cases/customer/change-status-customer.use-case';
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
  ) {}

  @Post()
  async create(
    @Body(new ZodValidationPipe(CreateCustomerSchema))
    request: CreateCustomerRequestDto,
  ) {
    return unwrap(await this.createCustomerUseCase.execute(request));
  }

  @Get(':id')
  async findById(@Param('id') id: string) {
    return unwrap(await this.findByIdCustomerUseCase.execute(id));
  }

  @Patch('change-status/:id')
  async changeStatus(@Param('id') id: string) {
    return unwrap(await this.changeStatusCustomerUseCase.execute(id));
  }

  @Patch(':id')
  async update(
    @Param('id') id: string,
    @Body() request: UpdateCustomerRequestDto,
  ) {
    return unwrap(await this.updateCustomerUseCase.execute(id, request));
  }

  @Get()
  async findAll() {
    return unwrap(await this.findAllCustomerUseCase.execute());
  }
}
