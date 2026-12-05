import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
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
import { GetCustomerHistoryUseCase } from 'src/application/use-cases/customer/get-customer-history.use-case';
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
    const customer = await this.createCustomerUseCase.execute(request);

    if (customer.isFailure()) {
      throw new BadRequestException(
        customer.getError()?.message ?? 'No se pudo crear el cliente',
      );
    }

    return customer.getValue();
  }

  @Get(':id/history')
  async findHistory(@Param('id') id: string) {
    return unwrap(await this.getCustomerHistoryUseCase.execute(id));
  }

  @Get(':id')
  async findById(@Param('id') id: string) {
    const customer = await this.findByIdCustomerUseCase.execute(id);

    if (customer.isFailure()) {
      throw new BadRequestException(
        customer.getError()?.message ?? 'No se pudo encontrar el cliente',
      );
    }

    return customer.getValue();
  }

  @Patch('change-status/:id')
  async changeStatus(@Param('id') id: string) {
    const customer = await this.changeStatusCustomerUseCase.execute(id);

    if (customer.isFailure()) {
      throw new BadRequestException(
        customer.getError()?.message ??
          'No se pudo cambiar el estado del.message',
      );
    }

    return customer.getValue();
  }

  @Patch(':id')
  async update(
    @Param('id') id: string,
    @Body() request: UpdateCustomerRequestDto,
  ) {
    const customer = await this.updateCustomerUseCase.execute(id, request);

    if (customer.isFailure()) {
      throw new BadRequestException(
        customer.getError()?.message ?? 'No se pudo actualizar el cliente',
      );
    }

    return customer.getValue();
  }

  @Get()
  async findAll() {
    const customers = await this.findAllCustomerUseCase.execute();

    if (customers.isFailure()) {
      throw new BadRequestException(
        customers.getError()?.message ?? 'No se pudo obtener los clientes',
      );
    }

    return customers.getValue();
  }
}
