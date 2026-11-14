import { CashRegisterStatusEnum } from 'src/domain/entities/cash-register.entity';

export interface DetailsCashRegisterOutput {
  id: string;
  initialAmount: number;
  expectedAmount: number | null;
  openedAt: Date;
  status: CashRegisterStatusEnum;
  closedAt: Date | null;
  countedAmount: number | null;
}
