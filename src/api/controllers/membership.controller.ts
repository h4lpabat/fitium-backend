import { Controller, Get, Param, Query } from '@nestjs/common';
import { ZodValidationPipe } from 'nestjs-zod';
import { FindAllMembershipsUseCase } from 'src/application/use-cases/membership/find-all-memberships.use-case';
import { FindByIdMembershipUseCase } from 'src/application/use-cases/membership/find-by-id-membership.use-case';
import { FindMembershipsByCustomerUseCase } from 'src/application/use-cases/membership/find-memberships-by-customer.use-case';
import {
  FindAllMembershipsQueryDto,
  FindAllMembershipsSchema,
  FindMembershipsByCustomerQueryDto,
  FindMembershipsByCustomerQuerySchema,
} from '../dtos/membership/find-all-memberships.request';
import { IdParamDto, IdParamSchema } from '../dtos/shared/id';
import { unwrap } from '../shared/unwrap';

/**
 * Membresías: SOLO LECTURA. Se crean únicamente al vender un plan
 * (`POST /sales/cash` o `/sales/installments`), dentro de la transacción de la
 * venta; por eso no hay POST/PATCH/DELETE aquí.
 */
@Controller('memberships')
export class MembershipController {
  constructor(
    private readonly findAllMembershipsUseCase: FindAllMembershipsUseCase,
    private readonly findMembershipsByCustomerUseCase: FindMembershipsByCustomerUseCase,
    private readonly findByIdMembershipUseCase: FindByIdMembershipUseCase,
  ) {}

  @Get()
  async findAll(
    @Query(new ZodValidationPipe(FindAllMembershipsSchema))
    query: FindAllMembershipsQueryDto,
  ) {
    return unwrap(await this.findAllMembershipsUseCase.execute(query));
  }

  // Declarada antes de `:id` para que "customer" no se interprete como un id.
  @Get('customer/:customerId')
  async findByCustomer(
    @Param('customerId', new ZodValidationPipe(IdParamSchema))
    customerId: IdParamDto,
    @Query(new ZodValidationPipe(FindMembershipsByCustomerQuerySchema))
    query: FindMembershipsByCustomerQueryDto,
  ) {
    return unwrap(
      await this.findMembershipsByCustomerUseCase.execute(customerId, query),
    );
  }

  @Get(':id')
  async findById(
    @Param('id', new ZodValidationPipe(IdParamSchema)) id: IdParamDto,
  ) {
    return unwrap(await this.findByIdMembershipUseCase.execute(id));
  }
}
