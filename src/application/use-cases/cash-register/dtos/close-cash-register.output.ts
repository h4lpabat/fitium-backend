import { CreateCashRegisterOutput } from './create-cash-register.output';

export interface CloseCashRegisterOutput extends CreateCashRegisterOutput {
  /** Σ pagos en efectivo de ventas no canceladas registrados en la caja. */
  cashPaymentsTotal: number;
  /** `countedAmount - expectedAmount`: negativo = faltante, positivo = sobrante. */
  difference: number | null;
}
