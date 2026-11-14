import { CashRegisterStatusEnum } from 'src/domain/entities/cash-register.entity';

export interface CreateCashRegisterOutput {
  id: string;
  initialAmount: number;
  openedAt: Date;
  status: CashRegisterStatusEnum;
  closedAt: Date | null;
  expectedAmount: number | null;
  countedAmount: number | null;
}
