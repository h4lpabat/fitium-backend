import { MembershipStatusEnum } from 'src/domain/enums/membership-status.enum';

export interface FindAllMembershipsInput {
  customerId?: string;
  /** Estado efectivo (ver `MembershipFilters.status`). */
  status?: MembershipStatusEnum;
}
