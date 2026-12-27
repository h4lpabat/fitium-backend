import { CashRegisterStatusEnum } from 'src/domain/entities/cash-register.entity';

export interface DetailsCashRegisterOutput {
  id: string;
  /** Consecutive number of the register (1, 2, 3...). */
  registerNumber: number;
  initialAmount: number;
  expectedAmount: number | null;
  openedAt: Date;
  status: CashRegisterStatusEnum;
  closedAt: Date | null;
  countedAmount: number | null;
}
