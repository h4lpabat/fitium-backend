import { Membership } from 'src/domain/entities/membership.entity';
import { MembershipStatusEnum } from 'src/domain/enums/membership-status.enum';
import { toDateOnlyString } from 'src/shared/bogota-date';
import { MembershipOutput } from '../use-cases/membership/dtos/membership.output';
import { CustomerHistoryMembershipOutput } from '../use-cases/customer/dtos/get-customer-history.output';

export class MembershipMapper {
  /**
   * @param today Día de calendario de Bogotá a las 00:00Z (`bogotaToday()`).
   *   Una membresía ACTIVE con `endDate <= today` se devuelve como EXPIRED
   *   aunque la BD aún no la haya marcado.
   */
  static toResponseDTO(membership: Membership, today: Date): MembershipOutput {
    if (!membership.isPersisted()) {
      throw new Error('La membresía no ha sido persistida');
    }

    return {
      id: membership.id as string,
      customerId: membership.customerId,
      planId: membership.planId,
      saleId: membership.saleId,
      startDate: toDateOnlyString(membership.startDate),
      endDate: toDateOnlyString(membership.endDate),
      status: MembershipMapper.effectiveStatus(membership, today),
      isCurrent: membership.isActive(today),
      createdAt: membership.createdAt,
    };
  }

  static effectiveStatus(
    membership: Membership,
    today: Date,
  ): MembershipStatusEnum {
    if (
      membership.status === MembershipStatusEnum.ACTIVE &&
      membership.endDate.getTime() <= today.getTime()
    ) {
      return MembershipStatusEnum.EXPIRED;
    }

    return membership.status;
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
