import { PageInput } from 'src/application/shared/page';
import { MembershipStatusEnum } from 'src/domain/enums/membership-status.enum';

export interface FindAllMembershipsInput extends PageInput {
  customerId?: string;
  /** Estado efectivo (ver `MembershipFilters.status`). */
  status?: MembershipStatusEnum;
}
