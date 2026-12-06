import { ApplicationError } from 'src/application/errors/application.error';
import { fromRepositoryError } from 'src/application/errors/error.mapper';
import { MembershipErrorCode } from 'src/application/errors/membership-error-codes';
import { MembershipMapper } from 'src/application/mappers/membership.mapper';
import { UnitOfWork } from 'src/application/shared/unit-of-work';
import { bogotaToday } from 'src/shared/bogota-date';
import { Result } from 'src/shared/result';
import { MembershipOutput } from './dtos/membership.output';
import { toMembershipQueryResult } from './membership-query-result';

/**
 * Una membresía por id, con su estado EFECTIVO a hoy (Bogotá). Solo lectura:
 * no marca EXPIRED en BD (eso lo hacen el listado y la venta de plan).
 */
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
        // Sin `expireOverdue`: sería un UPDATE de toda la tabla para leer una
        // fila. El mapper ya devuelve el estado efectivo de hoy (Bogotá).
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
