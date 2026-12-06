import { ApplicationError } from 'src/application/errors/application.error';
import { fromRepositoryError } from 'src/application/errors/error.mapper';
import { MembershipErrorCode } from 'src/application/errors/membership-error-codes';
import { MembershipMapper } from 'src/application/mappers/membership.mapper';
import {
  PageInput,
  PageOutput,
  resolvePage,
} from 'src/application/shared/page';
import { UnitOfWork } from 'src/application/shared/unit-of-work';
import { bogotaToday } from 'src/shared/bogota-date';
import { Result } from 'src/shared/result';
import { MembershipOutput } from './dtos/membership.output';
import { toMembershipQueryResult } from './membership-query-result';

/**
 * Historial de membresías de un cliente, paginado (más reciente primero). Si el cliente
 * no existe devuelve NOT_FOUND en lugar de una lista vacía. Antes de leer
 * marca EXPIRED las vencidas de ese cliente.
 */
export class FindMembershipsByCustomerUseCase {
  constructor(
    private readonly unitOfWork: UnitOfWork,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async execute(
    customerId: string,
    input: PageInput = {},
  ): Promise<Result<PageOutput<MembershipOutput>, ApplicationError>> {
    const today = bogotaToday(this.clock());
    const { page, pageSize } = resolvePage(input);

    const transactionResult = await this.unitOfWork.execute(
      async ({ customerRepository, membershipRepository }) => {
        const customerResult = await customerRepository.findById(customerId);
        if (customerResult.isFailure()) {
          throw fromRepositoryError(customerResult.getError());
        }
        const customer = customerResult.getValue();
        if (
          customer === null ||
          customer === undefined ||
          customer.id === null
        ) {
          throw ApplicationError.notFound(
            'Cliente no encontrado',
            MembershipErrorCode.CUSTOMER_NOT_FOUND,
          );
        }

        const expireResult = await membershipRepository.expireOverdue(
          today,
          customer.id,
        );
        if (expireResult.isFailure()) {
          throw fromRepositoryError(expireResult.getError());
        }

        const membershipsResult = await membershipRepository.findPage(
          { customerId: customer.id },
          { page, pageSize },
        );
        if (membershipsResult.isFailure()) {
          throw fromRepositoryError(membershipsResult.getError());
        }
        const { items, total } = membershipsResult.getValue();

        return {
          items: items.map((membership) =>
            MembershipMapper.toResponseDTO(membership, today),
          ),
          page,
          pageSize,
          total,
        };
      },
    );

    return toMembershipQueryResult(
      transactionResult,
      'No se pudieron obtener las membresías del cliente',
    );
  }
}
