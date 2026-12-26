import { PageInput } from 'src/application/shared/page';
import { MembershipStatusEnum } from 'src/domain/enums/membership-status.enum';

export interface FindAllMembershipsInput extends PageInput {
  customerId?: string;
  /** Estado efectivo (ver `MembershipFilters.status`). */
  status?: MembershipStatusEnum;
  /**
   * Calendar day (00:00Z): only memberships covering it
   * (`startDate <= activeOn < endDate`), excluding CANCELLED.
   */
  activeOn?: Date;
  /**
   * Calendar day (00:00Z): only memberships with `endDate >= endDateFrom`,
   * excluding CANCELLED.
   */
  endDateFrom?: Date;
}
