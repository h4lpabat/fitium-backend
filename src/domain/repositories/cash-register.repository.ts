import { Result } from 'src/shared/result';
import { RepositoryError } from '../errors/repository.error';
import { CashRegister } from '../entities/cash-register.entity';

export interface CloseCashRegisterCommand {
  id: string;
  closedById: string;
  countedAmount: number;
  closedAt: Date;
}

export interface CashRegisterRepository {
  create(
    cashRegister: CashRegister,
  ): Promise<Result<CashRegister, RepositoryError>>;
  update(
    cashRegister: CashRegister,
  ): Promise<Result<CashRegister, RepositoryError>>;
  close(
    cashRegister: CashRegister,
  ): Promise<Result<CashRegister, RepositoryError>>;
  findAll(): Promise<Result<CashRegister[], RepositoryError>>;
  findById(
    cashRegisterId: string,
  ): Promise<Result<CashRegister | null, RepositoryError>>;
  findOpen(): Promise<Result<CashRegister | null, RepositoryError>>;

  /**
   * Toma un bloqueo compartido (`FOR SHARE`) sobre la caja si está `OPEN`.
   * Devuelve `false` si la caja no existe o está cerrada.
   *
   * Debe llamarse DENTRO de la transacción de la venta: el bloqueo dura hasta
   * el commit/rollback y serializa la venta con el cierre de la caja (el
   * `UPDATE` del cierre necesita un bloqueo exclusivo sobre la misma fila).
   */
  lockOpenForSale(
    cashRegisterId: string,
  ): Promise<Result<boolean, RepositoryError>>;

  /**
   * Cierre condicional: `UPDATE ... WHERE id = $1 AND status = 'OPEN'`.
   * Devuelve `true` si cerró la caja y `false` si no había una caja abierta
   * con ese id (inexistente o ya cerrada). Deja `expectedAmount` sin tocar.
   */
  closeIfOpen(
    command: CloseCashRegisterCommand,
  ): Promise<Result<boolean, RepositoryError>>;

  /**
   * Suma, en la base de datos, los pagos en efectivo (`method = CASH`)
   * registrados en la caja cuya venta no está cancelada. 0 si no hay pagos.
   */
  sumCashPayments(
    cashRegisterId: string,
  ): Promise<Result<number, RepositoryError>>;

  /** Escribe el monto esperado de una caja y devuelve la caja actualizada. */
  saveExpectedAmount(
    cashRegisterId: string,
    expectedAmount: number,
  ): Promise<Result<CashRegister, RepositoryError>>;
}
