import { ApplicationError } from 'src/application/errors/application.error';
import { fromRepositoryError } from 'src/application/errors/error.mapper';
import { MembershipMapper } from 'src/application/mappers/membership.mapper';
import { UnitOfWork } from 'src/application/shared/unit-of-work';
import { bogotaToday } from 'src/shared/bogota-date';
import { Result } from 'src/shared/result';
import { FindAllMembershipsInput } from './dtos/find-all-memberships.input';
import { MembershipOutput } from './dtos/membership.output';
import { toMembershipQueryResult } from './membership-query-result';

/**
 * Lista membresías (filtros opcionales: cliente y estado efectivo). Antes de
 * leer marca EXPIRED las vencidas (`expireOverdue`) en la misma transacción.
 */
export class FindAllMembershipsUseCase {
  constructor(
    private readonly unitOfWork: UnitOfWork,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async execute(
    input: FindAllMembershipsInput = {},
  ): Promise<Result<MembershipOutput[], ApplicationError>> {
    const today = bogotaToday(this.clock());

    const transactionResult = await this.unitOfWork.execute(
      async ({ membershipRepository }) => {
        const expireResult = await membershipRepository.expireOverdue(today);
        if (expireResult.isFailure()) {
          throw fromRepositoryError(expireResult.getError());
        }

        const membershipsResult = await membershipRepository.findAll({
          customerId: input.customerId,
          status: input.status,
          today,
        });
        if (membershipsResult.isFailure()) {
          throw fromRepositoryError(membershipsResult.getError());
        }

        return membershipsResult
          .getValue()
          .map((membership) =>
            MembershipMapper.toResponseDTO(membership, today),
          );
      },
    );

    return toMembershipQueryResult(
      transactionResult,
      'No se pudieron obtener las membresías',
    );
  }
}
