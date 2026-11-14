import { Result } from 'src/shared/result';
import { ApplicationError } from 'src/application/errors/application.error';
import { MembershipRepository } from 'src/domain/repositories/membership.repository';
import { CreateMembershipOutput } from './dtos/create-membership.output';
import { MembershipMapper } from 'src/application/mappers/membership.mapper';
import { fromRepositoryError } from 'src/application/errors/error.mapper';

export class FindAllMembershipUseCase {
  constructor(private _membershipRepository: MembershipRepository) {}

  async execute(): Promise<Result<CreateMembershipOutput[], ApplicationError>> {
    const result = await this._membershipRepository.findAll();

    if (result.isFailure()) {
      return Result.fail(fromRepositoryError(result.getError()));
    }

    const memberships = result.getValue();

    return Result.ok(
      memberships.map((membership) =>
        MembershipMapper.toResponseDTO(membership),
      ),
    );
  }
}
