import { MembershipStatusEnum } from 'src/domain/enums/membership-status.enum';

export interface MembershipOutput {
  id: string;
  customerId: string;
  planId: string;
  saleId: string;
  /** Día de calendario `YYYY-MM-DD` (inclusive). */
  startDate: string;
  /**
   * Día de calendario `YYYY-MM-DD` (EXCLUSIVO): la membresía cubre hasta el
   * día anterior. Se devuelve como texto para que un cliente en UTC-5 no lo
   * muestre un día antes al interpretarlo como instante UTC.
   */
  endDate: string;
  /** Estado efectivo hoy (Bogotá): ACTIVE con `endDate <= hoy` sale EXPIRED. */
  status: MembershipStatusEnum;
  /** `true` si hoy está dentro de `[startDate, endDate)` (no programada a futuro). */
  isCurrent: boolean;
  createdAt: Date | null;
}
