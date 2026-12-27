import { CashRegisterStatusEnum } from 'src/domain/entities/cash-register.entity';

/** Resumen de caja (todos los montos en COP enteros). */
export interface CashRegisterSummaryOutput {
  id: string;
  /** Consecutive number of the register (1, 2, 3...). */
  registerNumber: number;
  status: CashRegisterStatusEnum;
  openedAt: Date;
  closedAt: Date | null;
  initialAmount: number;
  /** Σ pagos registrados en la caja, por método, de ventas no canceladas. */
  paymentsByMethod: { CASH: number; CARD: number; TRANSFER: number };
  /** initialAmount + pagos CASH, calculado ahora (también en caja cerrada). */
  expectedCashNow: number;
  /** Valor guardado al cerrar (null si la caja sigue abierta). */
  expectedAmount: number | null;
  countedAmount: number | null;
  /** countedAmount - expectedAmount (null si la caja sigue abierta). */
  difference: number | null;
  /** Ventas no canceladas con cashRegisterId = id. */
  salesCount: number;
  cancelledSalesCount: number;
  /** Σ pendingBalance de ventas PENDING creadas en esta caja (informativo). */
  pendingBalanceTotal: number;
}
