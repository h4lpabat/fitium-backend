import { MembershipPlanRepository } from 'src/domain/repositories/membership-plan.repository';
import { UpdateMembershipPlanInput } from './dtos/update-membership-plan.input';
import { Result } from 'src/shared/result';
import { CreateMembershipPlanOutput } from './dtos/create-membership-plan.output';
import { ApplicationError } from 'src/application/errors/application.error';
import { MembershipPlanMapper } from 'src/application/mappers/membership-plan.mapper';

export class UpdateMembershipPlanUseCase {
  constructor(
    private readonly _membershipPlanRepository: MembershipPlanRepository,
  ) {}

  async execute(
    id: string,
    input: UpdateMembershipPlanInput,
  ): Promise<Result<CreateMembershipPlanOutput, ApplicationError>> {
    const result = await this._membershipPlanRepository.findById(id);

    if (result.isFailure()) {
      return Result.fail(
        new ApplicationError(result.getError().message, 'CONFLICT'),
      );
    }

    const plan = result.getValue();

    let updatedPlan = plan;

    if (input.name) {
      const result = updatedPlan.changeName(input.name);
      if (result.isFailure()) {
        return Result.fail(
          new ApplicationError(result.getError().message, 'CONFLICT'),
        );
      }
      updatedPlan = result.getValue();
    }

    if (input.durationDays) {
      const result = updatedPlan.changeDurationDays(input.durationDays);
      if (result.isFailure()) {
        return Result.fail(
          new ApplicationError(result.getError().message, 'CONFLICT'),
        );
      }
      updatedPlan = result.getValue();
    }

    if (input.price) {
      const result = updatedPlan.changePrice(input.price);
      if (result.isFailure()) {
        return Result.fail(
          new ApplicationError(result.getError().message, 'CONFLICT'),
        );
      }
      updatedPlan = result.getValue();
    }

    const savedPlan = await this._membershipPlanRepository.update(updatedPlan);

    if (savedPlan.isFailure()) {
      return Result.fail(
        new ApplicationError(savedPlan.getError().message, 'CONFLICT'),
      );
    }
    return Result.ok(MembershipPlanMapper.toResponseDTO(savedPlan.getValue()));
  }
}
