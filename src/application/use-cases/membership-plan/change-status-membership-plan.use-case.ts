import { Result } from 'src/shared/result';
import { ApplicationError } from 'src/application/errors/application.error';
import { CreateMembershipPlanOutput } from './dtos/create-membership-plan.output';
import { MembershipPlanMapper } from 'src/application/mappers/membership-plan.mapper';
import { MembershipPlanRepository } from 'src/domain/repositories/membership-plan.repository';

export class ChangeStatusMembershipPlanUseCase {
  constructor(
    private readonly _membershipPlanRepository: MembershipPlanRepository,
  ) {}

  async execute(
    id: string,
  ): Promise<Result<CreateMembershipPlanOutput, ApplicationError>> {
    const result = await this._membershipPlanRepository.findById(id);

    if (result.isFailure()) {
      return Result.fail(
        new ApplicationError(result.getError().message, 'CONFLICT'),
      );
    }

    const plan = result.getValue();

    let updatedPlan = plan;

    if (plan.isActive) {
      const result = updatedPlan.deactivate();

      if (result.isFailure()) {
        return Result.fail(
          new ApplicationError(result.getError().message, 'CONFLICT'),
        );
      }

      updatedPlan = result.getValue();
    } else {
      const result = updatedPlan.activate();

      if (result.isFailure()) {
        return Result.fail(
          new ApplicationError(result.getError().message, 'CONFLICT'),
        );
      }

      updatedPlan = result.getValue();
    }

    const updateResult =
      await this._membershipPlanRepository.update(updatedPlan);

    if (updateResult.isFailure()) {
      return Result.fail(
        new ApplicationError(updateResult.getError().message, 'CONFLICT'),
      );
    }

    return Result.ok(
      MembershipPlanMapper.toResponseDTO(updateResult.getValue()),
    );
  }
}
