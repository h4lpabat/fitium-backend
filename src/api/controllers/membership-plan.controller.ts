import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { CreateMembershipPlanUseCase } from 'src/application/use-cases/membership-plan/create-membership-plan.use-case';
import { UpdateMembershipPlanUseCase } from 'src/application/use-cases/membership-plan/update-membership-plan.use-case';
import { FindAllMembershipPlanUseCase } from 'src/application/use-cases/membership-plan/find-all-membership-plan';
import {
  CreateMembershipPlanRequestDto,
  CreateMembershipPlanSchema,
} from '../dtos/membership-plan/create-membership-plan.request';
import {
  UpdateMembershipPlanRequestDto,
  UpdateMembershipPlanSchema,
} from '../dtos/membership-plan/update-membership-plan.request';
import { ChangeStatusMembershipPlanUseCase } from 'src/application/use-cases/membership-plan/change-status-membership-plan.use-case';
import { unwrap } from '../shared/unwrap';
import { ZodValidationPipe } from 'nestjs-zod';
import { IdParamSchema } from '../dtos/shared/id';

@Controller('membership-plans')
export class MembershipPlanController {
  constructor(
    private readonly createMembershipPlanUseCase: CreateMembershipPlanUseCase,
    private readonly updateMembershipPlanUseCase: UpdateMembershipPlanUseCase,
    private readonly changeStatusMembershipUseCase: ChangeStatusMembershipPlanUseCase,
    private readonly findAllMembershipPalnUseCase: FindAllMembershipPlanUseCase,
  ) {}

  @Post()
  async create(
    @Body(new ZodValidationPipe(CreateMembershipPlanSchema))
    request: CreateMembershipPlanRequestDto,
  ) {
    return unwrap(await this.createMembershipPlanUseCase.execute(request));
  }

  @Patch(':id')
  async update(
    @Param('id', new ZodValidationPipe(IdParamSchema)) id: string,
    @Body(new ZodValidationPipe(UpdateMembershipPlanSchema))
    request: UpdateMembershipPlanRequestDto,
  ) {
    return unwrap(await this.updateMembershipPlanUseCase.execute(id, request));
  }

  @Patch('change-status/:id')
  async changeStatus(
    @Param('id', new ZodValidationPipe(IdParamSchema)) id: string,
  ) {
    return unwrap(await this.changeStatusMembershipUseCase.execute(id));
  }

  @Get()
  async findAll() {
    return unwrap(await this.findAllMembershipPalnUseCase.execute());
  }
}
