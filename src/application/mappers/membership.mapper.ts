import { Membership } from 'src/domain/entities/membership.entity';
import { CreateMembershipOutput } from '../use-cases/membership/dtos/create-membership.output';
import { CustomerHistoryMembershipOutput } from '../use-cases/customer/dtos/get-customer-history.output';

export class MembershipMapper {
  static toResponseDTO(membership: Membership): CreateMembershipOutput {
    if (!membership.isPersisted()) {
      throw new Error('El plan de membresía no ha sido persistido');
    }

    return {
      id: membership.id as string,
      customerId: membership.customerId,
      planId: membership.planId,
      startDate: membership.startDate,
      endDate: membership.endDate,
    };
  }

  static toHistoryDTO(
    membership: Membership,
    planName: string | null,
  ): CustomerHistoryMembershipOutput {
    if (!membership.isPersisted()) {
      throw new Error('La membresía no ha sido persistida');
    }

    return {
      id: membership.id as string,
      planName,
      startDate: membership.startDate,
      endDate: membership.endDate,
      status: membership.status,
    };
  }
}
