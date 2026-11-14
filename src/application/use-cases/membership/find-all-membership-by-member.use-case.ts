import { Result } from 'src/shared/result';
import { ApplicationError } from 'src/application/errors/application.error';
import { MembershipRepository } from 'src/domain/repositories/membership.repository';
import { CreateMembershipOutput } from './dtos/create-membership.output';
import { MembershipMapper } from 'src/application/mappers/membership.mapper';
import { CustomerRepository } from 'src/domain/repositories/customer.repository';

export class FindAllMembershipByMemberUseCase {
  constructor(
    private _membershipRepository: MembershipRepository,
    private readonly _memberRepository: CustomerRepository,
  ) {}

  async execute(
    memberId: string,
  ): Promise<Result<CreateMembershipOutput[], ApplicationError>> {
    const memberResult = await this._memberRepository.findById(memberId);

    if (memberResult.isFailure()) {
      return Result.fail(
        new ApplicationError(memberResult.getError().message, 'CONFLICT'),
      );
    }

    const result = await this._membershipRepository.findAllByMemberId(memberId);

    if (result.isFailure()) {
      return Result.fail(
        new ApplicationError(result.getError().message, 'CONFLICT'),
      );
    }

    const memberships = result.getValue();

    return Result.ok(
      memberships.map((membership) =>
        MembershipMapper.toResponseDTO(membership),
      ),
    );
  }
}
