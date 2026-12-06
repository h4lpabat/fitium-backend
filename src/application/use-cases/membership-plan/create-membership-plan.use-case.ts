import { MembershipPlanRepository } from 'src/domain/repositories/membership-plan.repository';
import { CreateMembershipPlanInput } from './dtos/create-membership-plan.input';
import { CreateMembershipPlanOutput } from './dtos/create-membership-plan.output';
import { ApplicationError } from 'src/application/errors/application.error';
import { Result } from 'src/shared/result';
import { MembershipPlan } from 'src/domain/entities/membership-plan.entity';
import { MembershipPlanMapper } from 'src/application/mappers/membership-plan.mapper';
import {
  fromDomainError,
  fromRepositoryError,
} from 'src/application/errors/error.mapper';

export class CreateMembershipPlanUseCase {
  constructor(private membershipPlanRepository: MembershipPlanRepository) {}

  public async execute(
    command: CreateMembershipPlanInput,
  ): Promise<Result<CreateMembershipPlanOutput, ApplicationError>> {
    const planResult = MembershipPlan.create({
      name: command.name,
      durationDays: command.durationDays,
      durationMonths: command.durationMonths,
      price: command.price,
    });

    if (planResult.isFailure()) {
      return Result.fail(fromDomainError(planResult.getError()));
    }

    const plan = planResult.getValue();

    const saved = await this.membershipPlanRepository.create(plan);

    if (saved.isFailure()) {
      return Result.fail(fromRepositoryError(saved.getError()));
    }

    return Result.ok(MembershipPlanMapper.toResponseDTO(saved.getValue()));
  }
}
