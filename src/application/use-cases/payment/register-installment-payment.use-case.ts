import { ApplicationError } from 'src/application/errors/application.error';
import { AuthErrorCode } from 'src/application/errors/error-codes';
import {
  fromDomainError,
  fromRepositoryError,
} from 'src/application/errors/error.mapper';
import { PaymentErrorCode } from 'src/application/errors/payment-error-codes';
import { PaymentMapper } from 'src/application/mappers/payment.mapper';
import { AppLogger } from 'src/application/shared/app-logger';
import { UnitOfWork } from 'src/application/shared/unit-of-work';
import { Payment } from 'src/domain/entities/payment.entity';
import { PaymentTypeEnum } from 'src/domain/entities/sale.entity';
import { Result } from 'src/shared/result';
import { RegisterInstallmentPaymentInput } from './dtos/register-installment-payment.input';
import { RegisterInstallmentPaymentOutput } from './dtos/register-installment-payment.output';
import { logSafely } from 'src/application/shared/log-safely';
import {
  findPaymentReplay,
  PaymentRequestFingerprint,
} from './payment-idempotency';

/**
 * Registra un abono a una venta a plazos en UNA transacción.
 *
 * Orden de bloqueos (importante para la concurrencia):
 * 1. Usuario autenticado: debe existir y estar activo.
 * 2. Caja abierta (`findOpen`) + bloqueo compartido `FOR SHARE` sobre ella
 *    (`lockOpenForSale`, el mismo que usa la venta). El cierre de caja hace un
 *    `UPDATE` que necesita bloqueo exclusivo sobre esa fila, así que el abono
 *    no puede caer en una caja que se está cerrando, y el cierre que llegue
 *    después lo ve en `sumCashPayments`.
 * 3. Bloqueo exclusivo `FOR UPDATE` sobre la venta (`lockSaleForPayment`).
 *    Serializa dos abonos simultáneos a la misma venta.
 * 4. DESPUÉS del bloqueo se lee la venta: en READ COMMITTED esa lectura ve el
 *    saldo ya confirmado por un abono anterior, así que nunca se paga de más.
 * 5. Escrituras: venta (saldo y estado) y pago.
 *
 * Todo fallo LANZA dentro de `unitOfWork.execute`, de modo que se hace
 * rollback completo (el UnitOfWork solo revierte si el callback lanza).
 *
 * Idempotency (`input.idempotencyKey`):
 * 0. Before any lock, the payment stored under the key is looked up: same
 *    user and payload -> its response is returned with no writes; otherwise
 *    409 `IDEMPOTENCY_KEY_REUSED`.
 * 6. The key is written with the payment (UNIQUE index). If a concurrent
 *    request with the same key commits first, this transaction fails (P2002
 *    on the key, or e.g. `SALE_ALREADY_PAID` once the winner settled the
 *    sale), is rolled back, and the stored payment is re-read and returned.
 */
export class RegisterInstallmentPaymentUseCase {
  constructor(
    private readonly unitOfWork: UnitOfWork,
    private readonly logger: AppLogger,
  ) {}

  async execute(
    userId: string,
    input: RegisterInstallmentPaymentInput,
  ): Promise<Result<RegisterInstallmentPaymentOutput, ApplicationError>> {
    const idempotencyKey = input.idempotencyKey ?? null;
    const fingerprint: PaymentRequestFingerprint = {
      userId,
      saleId: input.saleId,
      amount: input.amount,
      method: input.method,
    };

    const transactionResult = await this.unitOfWork.execute(async (repos) => {
      // --- 0. Idempotent replay (reads only, before any lock) -------------
      if (idempotencyKey !== null) {
        const replay = await findPaymentReplay(
          repos,
          idempotencyKey,
          fingerprint,
        );
        if (replay !== null) {
          return { output: replay, replayed: true };
        }
      }

      const {
        userRepository,
        cashRegisterRepository,
        saleRepository,
        paymentRepository,
      } = repos;
      // --- 1. Usuario autenticado ------------------------------------------
      const userResult = await userRepository.findById(userId);
      if (userResult.isFailure()) {
        throw fromRepositoryError(userResult.getError());
      }
      const user = userResult.getValue();
      if (user === null || user === undefined || user.id === null) {
        throw ApplicationError.notFound(
          'Usuario no encontrado',
          PaymentErrorCode.USER_NOT_FOUND,
        );
      }
      if (!user.isActive) {
        throw ApplicationError.forbidden(
          'La cuenta está desactivada',
          AuthErrorCode.INACTIVE_ACCOUNT,
        );
      }

      // --- 2. Caja abierta + bloqueo compartido ----------------------------
      const openResult = await cashRegisterRepository.findOpen();
      if (openResult.isFailure()) {
        throw fromRepositoryError(openResult.getError());
      }
      const openCash = openResult.getValue();
      if (openCash === null || openCash === undefined || openCash.id === null) {
        throw ApplicationError.conflict(
          'No hay una caja abierta para registrar el abono',
          PaymentErrorCode.CASH_REGISTER_NOT_OPEN,
        );
      }
      const cashRegisterId = openCash.id;

      const cashLockResult =
        await cashRegisterRepository.lockOpenForSale(cashRegisterId);
      if (cashLockResult.isFailure()) {
        throw fromRepositoryError(cashLockResult.getError());
      }
      if (!cashLockResult.getValue()) {
        // La caja se cerró entre `findOpen` y el bloqueo.
        throw ApplicationError.conflict(
          'La caja se cerró mientras se registraba el abono',
          PaymentErrorCode.CASH_REGISTER_NOT_OPEN,
          { cashRegisterId },
        );
      }

      // --- 3. Bloqueo exclusivo de la venta --------------------------------
      const saleLockResult = await paymentRepository.lockSaleForPayment(
        input.saleId,
      );
      if (saleLockResult.isFailure()) {
        throw fromRepositoryError(saleLockResult.getError());
      }
      if (!saleLockResult.getValue()) {
        throw ApplicationError.notFound(
          'Venta no encontrada',
          PaymentErrorCode.SALE_NOT_FOUND,
        );
      }

      // --- 4. Lectura de la venta DESPUÉS del bloqueo ---------------------
      const saleResult = await saleRepository.findById(input.saleId);
      if (saleResult.isFailure()) {
        throw fromRepositoryError(saleResult.getError());
      }
      const sale = saleResult.getValue();
      if (sale === null || sale === undefined || sale.id === null) {
        throw ApplicationError.notFound(
          'Venta no encontrada',
          PaymentErrorCode.SALE_NOT_FOUND,
        );
      }

      if (sale.paymentType !== PaymentTypeEnum.INSTALLMENTS) {
        throw ApplicationError.conflict(
          'Solo se pueden registrar abonos en ventas a plazos',
          PaymentErrorCode.SALE_NOT_INSTALLMENTS,
          { saleId: sale.id, paymentType: sale.paymentType },
        );
      }
      if (sale.isCancelled()) {
        throw ApplicationError.conflict(
          'No se puede registrar un abono en una venta cancelada',
          PaymentErrorCode.SALE_CANCELLED,
          { saleId: sale.id },
        );
      }
      if (sale.isPaid() || !sale.hasPendingBalance()) {
        throw ApplicationError.conflict(
          'La venta ya está pagada',
          PaymentErrorCode.SALE_ALREADY_PAID,
          { saleId: sale.id },
        );
      }
      if (
        typeof input.amount === 'number' &&
        input.amount > sale.pendingBalance
      ) {
        throw ApplicationError.validation(
          `El abono no puede superar el saldo pendiente (${sale.pendingBalance})`,
          PaymentErrorCode.AMOUNT_EXCEEDS_BALANCE,
          { saleId: sale.id, pendingBalance: sale.pendingBalance },
        );
      }

      // Pago validado ANTES de la primera escritura (monto, medio, ids).
      const paymentResult = Payment.create({
        saleId: sale.id,
        cashRegisterId,
        userId: user.id,
        amount: input.amount,
        method: input.method,
      });
      if (paymentResult.isFailure()) {
        throw fromDomainError(paymentResult.getError());
      }

      // Regla de la venta (cancelada, pagada, monto <= saldo). Las
      // comprobaciones anteriores solo dan códigos más específicos.
      const updatedSaleResult = sale.registerPayment(input.amount);
      if (updatedSaleResult.isFailure()) {
        throw fromDomainError(updatedSaleResult.getError());
      }

      // --- 5. Escrituras ---------------------------------------------------
      const savedSaleResult = await saleRepository.update(
        updatedSaleResult.getValue(),
      );
      if (savedSaleResult.isFailure()) {
        throw fromRepositoryError(savedSaleResult.getError());
      }

      const savedPaymentResult = await paymentRepository.create(
        paymentResult.getValue(),
        idempotencyKey,
      );
      if (savedPaymentResult.isFailure()) {
        throw fromRepositoryError(savedPaymentResult.getError());
      }

      return {
        output: PaymentMapper.toInstallmentResponseDTO(
          savedPaymentResult.getValue(),
          savedSaleResult.getValue(),
        ),
        replayed: false,
      };
    });

    if (transactionResult.isFailure()) {
      const raw = transactionResult.getError();
      const error =
        raw instanceof ApplicationError
          ? raw
          : ApplicationError.internal(
              'No se pudo registrar el abono',
              PaymentErrorCode.CREATE_FAILED,
              raw,
            );

      // Lost race against a concurrent request with the same key: our
      // transaction was rolled back; return the payment the winner stored.
      if (
        idempotencyKey !== null &&
        error.code !== PaymentErrorCode.IDEMPOTENCY_KEY_REUSED
      ) {
        const replayResult = await this.unitOfWork.execute((repos) =>
          findPaymentReplay(repos, idempotencyKey, fingerprint),
        );
        if (replayResult.isSuccess() && replayResult.getValue() !== null) {
          const replayed =
            replayResult.getValue() as RegisterInstallmentPaymentOutput;
          this.logReplay(replayed);
          return Result.ok(replayed);
        }
        const replayError = replayResult.isFailure()
          ? replayResult.getError()
          : null;
        if (
          replayError instanceof ApplicationError &&
          replayError.code === PaymentErrorCode.IDEMPOTENCY_KEY_REUSED
        ) {
          return Result.fail(replayError);
        }
      }

      // Solo fallos de infraestructura: los rechazos de negocio (sin caja,
      // venta pagada/anulada, monto excedido) ya salen en el access log.
      if (error.kind === 'INFRASTRUCTURE' || error.kind === 'INTERNAL') {
        logSafely(this.logger, 'warn', 'payment.installment.failed', () => ({
          saleId: input.saleId,
          code: error.code,
        }));
      }

      return Result.fail(error);
    }

    // Después del commit: un rollback nunca registra "abono registrado".
    const { output, replayed } = transactionResult.getValue();
    if (replayed) {
      this.logReplay(output);
      return Result.ok(output);
    }
    logSafely(this.logger, 'info', 'payment.installment.registered', () => ({
      paymentId: output.payment.id,
      saleId: output.sale.id,
      // Caja ABIERTA donde entra el dinero (puede no ser la de la venta).
      cashRegisterId: output.payment.cashRegisterId,
      amount: output.payment.amount,
      method: output.payment.method,
      pendingBalance: output.sale.pendingBalance,
      saleStatus: output.sale.status,
    }));

    return Result.ok(output);
  }

  private logReplay(output: RegisterInstallmentPaymentOutput): void {
    logSafely(
      this.logger,
      'info',
      'payment.installment.idempotent_replay',
      () => ({
        paymentId: output.payment.id,
        saleId: output.sale.id,
      }),
    );
  }
}
