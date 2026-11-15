import { ApplicationError } from 'src/application/errors/application.error';
import { fromRepositoryError } from 'src/application/errors/error.mapper';
import { MembershipErrorCode } from 'src/application/errors/membership-error-codes';
import { MembershipMapper } from 'src/application/mappers/membership.mapper';
import { UnitOfWork } from 'src/application/shared/unit-of-work';
import { bogotaToday } from 'src/shared/bogota-date';
import { Result } from 'src/shared/result';
import { MembershipOutput } from './dtos/membership.output';
import { toMembershipQueryResult } from './membership-query-result';

export class FindByIdMembershipUseCase {
  constructor(
    private readonly unitOfWork: UnitOfWork,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async execute(
    id: string,
  ): Promise<Result<MembershipOutput, ApplicationError>> {
    const today = bogotaToday(this.clock());

    const transactionResult = await this.unitOfWork.execute(
      async ({ membershipRepository }) => {
        const expireResult = await membershipRepository.expireOverdue(today);
        if (expireResult.isFailure()) {
          throw fromRepositoryError(expireResult.getError());
        }

        const membershipResult = await membershipRepository.findById(id);
        if (membershipResult.isFailure()) {
          throw fromRepositoryError(membershipResult.getError());
        }
        const membership = membershipResult.getValue();
        if (membership === null || membership === undefined) {
          throw ApplicationError.notFound(
            'Membresía no encontrada',
            MembershipErrorCode.NOT_FOUND,
          );
        }

        return MembershipMapper.toResponseDTO(membership, today);
      },
    );

    return toMembershipQueryResult(
      transactionResult,
      'No se pudo obtener la membresía',
    );
  }
}
