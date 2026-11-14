import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { CreateMembershipPlanUseCase } from 'src/application/use-cases/membership-plan/create-membership-plan.use-case';
import { UpdateMembershipPlanUseCase } from 'src/application/use-cases/membership-plan/update-membership-plan.use-case';
import { FindAllMembershipPlanUseCase } from 'src/application/use-cases/membership-plan/find-all-membership-plan';
import { CreateMembershipPlanRequestDto } from '../dtos/membership-plan/create-membership-plan.request';
import { UpdateMembershipPlanRequestDto } from '../dtos/membership-plan/update-membership-plan.request';
import { ChangeStatusMembershipPlanUseCase } from 'src/application/use-cases/membership-plan/change-status-membership-plan.use-case';
import { unwrap } from '../shared/unwrap';
import { ZodValidationPipe } from 'nestjs-zod';

@Controller('membership-plans')
export class MembershipPlanController {
  constructor(
    private readonly createMembershipPlanUseCase: CreateMembershipPlanUseCase,
    private readonly updateMembershipPlanUseCase: UpdateMembershipPlanUseCase,
    private readonly changeStatusMembershipUseCase: ChangeStatusMembershipPlanUseCase,
    private readonly findAllMembershipPalnUseCase: FindAllMembershipPlanUseCase,
  ) {}

  @Post()
  async create(@Body() request: CreateMembershipPlanRequestDto) {
    return unwrap(await this.createMembershipPlanUseCase.execute(request));
  }

  @Patch(':id')
  async update(
    @Param('id') id: string,
    @Body(new ZodValidationPipe()) request: UpdateMembershipPlanRequestDto,
  ) {
    return unwrap(await this.updateMembershipPlanUseCase.execute(id, request));
  }

  @Patch('change-status/:id')
  async changeStatus(@Param('id') id: string) {
    return unwrap(await this.changeStatusMembershipUseCase.execute(id));
  }

  @Get()
  async findAll() {
    return unwrap(await this.findAllMembershipPalnUseCase.execute());
  }
}
