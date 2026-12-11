import { Result } from 'src/shared/result';
import { Payment } from '../entities/payment.entity';
import { RepositoryError } from '../errors/repository.error';

export interface PaymentFilters {
  cashRegisterId?: string;
  saleId?: string;
  startDate?: Date;
  endDate?: Date;
}

export interface PaymentRepository {
  /**
   * `idempotencyKey` (UUID, optional) is stored in `payments.idempotency_key`
   * (UNIQUE): a second payment with the same key fails with `DUPLICATE`.
   */
  create(
    payment: Payment,
    idempotencyKey?: string | null,
  ): Promise<Result<Payment, RepositoryError>>;

  /** Payment registered with this `Idempotency-Key`, or `null`. */
  findByIdempotencyKey(
    idempotencyKey: string,
  ): Promise<Result<Payment | null, RepositoryError>>;
  findById(id: string): Promise<Result<Payment | null, RepositoryError>>;

  /** Pagos de una venta, en orden cronológico (el más antiguo primero). */
  findBySaleId(saleId: string): Promise<Result<Payment[], RepositoryError>>;

  /** Pagos que cumplen los filtros, del más reciente al más antiguo. */
  findAll(
    filters?: PaymentFilters,
  ): Promise<Result<Payment[], RepositoryError>>;

  /**
   * Toma un bloqueo exclusivo de fila (`SELECT ... FOR UPDATE`) sobre la
   * venta. Devuelve `false` si la venta no existe.
   *
   * Debe llamarse DENTRO de la transacción del abono y ANTES de leer el saldo
   * pendiente: dos abonos simultáneos a la misma venta quedan serializados
   * (el segundo espera al commit del primero y, en READ COMMITTED, su lectura
   * posterior ve el saldo ya descontado).
   */
  lockSaleForPayment(saleId: string): Promise<Result<boolean, RepositoryError>>;
}
