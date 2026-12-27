import { CashRegisterStatusEnum } from 'src/domain/entities/cash-register.entity';

export interface CreateCashRegisterOutput {
  id: string;
  /** Consecutive number of the register (1, 2, 3...). */
  registerNumber: number;
  initialAmount: number;
  openedAt: Date;
  status: CashRegisterStatusEnum;
  closedAt: Date | null;
  expectedAmount: number | null;
  countedAmount: number | null;
}
