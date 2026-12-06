import { MembershipPlanRepository } from 'src/domain/repositories/membership-plan.repository';
import { Result } from 'src/shared/result';
import { CreateMembershipPlanOutput } from './dtos/create-membership-plan.output';
import { ApplicationError } from 'src/application/errors/application.error';
import { MembershipPlanMapper } from 'src/application/mappers/membership-plan.mapper';
import { fromRepositoryError } from 'src/application/errors/error.mapper';

export class FindAllMembershipPlanUseCase {
  constructor(private _membershipPlanRepository: MembershipPlanRepository) {}

  async execute(): Promise<
    Result<CreateMembershipPlanOutput[], ApplicationError>
  > {
    const result = await this._membershipPlanRepository.findAll();

    if (result.isFailure()) {
      return Result.fail(fromRepositoryError(result.getError()));
    }

    const plans = result.getValue();

    return Result.ok(
      plans.map((plan) => MembershipPlanMapper.toResponseDTO(plan)),
    );
  }
}
