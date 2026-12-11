import { ApplicationError } from 'src/application/errors/application.error';
import { fromRepositoryError } from 'src/application/errors/error.mapper';
import { PaymentErrorCode } from 'src/application/errors/payment-error-codes';
import { PaymentMapper } from 'src/application/mappers/payment.mapper';
import { UnitOfWorkRepositories } from 'src/application/shared/unit-of-work';
import { PaymentMethodEnum } from 'src/domain/entities/sale.entity';
import { RegisterInstallmentPaymentOutput } from './dtos/register-installment-payment.output';

/** What an installment payment request asks for. */
export interface PaymentRequestFingerprint {
  userId: string;
  saleId: string;
  amount: number;
  method: PaymentMethodEnum;
}

/**
 * Looks up the payment already registered with `idempotencyKey`.
 *
 * - No payment with that key -> `null` (the caller registers a new one).
 * - Same user, sale, amount and method -> the creation response rebuilt from
 *   the stored payment and the CURRENT state of its sale. Reads only.
 * - Otherwise -> THROWS `CONFLICT IDEMPOTENCY_KEY_REUSED`.
 *
 * Meant to run INSIDE `UnitOfWork.execute`: repository failures THROW.
 */
export async function findPaymentReplay(
  {
    paymentRepository,
    saleRepository,
  }: Pick<UnitOfWorkRepositories, 'paymentRepository' | 'saleRepository'>,
  idempotencyKey: string,
  request: PaymentRequestFingerprint,
): Promise<RegisterInstallmentPaymentOutput | null> {
  const paymentResult =
    await paymentRepository.findByIdempotencyKey(idempotencyKey);
  if (paymentResult.isFailure()) {
    throw fromRepositoryError(paymentResult.getError());
  }
  const payment = paymentResult.getValue();
  if (payment === null || payment === undefined) {
    return null;
  }

  if (
    normalizeId(payment.userId) !== normalizeId(request.userId) ||
    normalizeId(payment.saleId) !== normalizeId(request.saleId) ||
    payment.amount !== request.amount ||
    payment.method !== request.method
  ) {
    throw ApplicationError.conflict(
      'Esta clave de idempotencia ya se usó para otra operación',
      PaymentErrorCode.IDEMPOTENCY_KEY_REUSED,
    );
  }

  const saleResult = await saleRepository.findById(payment.saleId);
  if (saleResult.isFailure()) {
    throw fromRepositoryError(saleResult.getError());
  }
  const sale = saleResult.getValue();
  if (sale === null || sale === undefined) {
    // FK payments.sale_id -> sales.id: a stored payment without its sale is
    // corrupt data, not a business case.
    throw new Error('El pago registrado no tiene venta asociada');
  }

  return PaymentMapper.toInstallmentResponseDTO(payment, sale);
}

function normalizeId(id: string): string {
  return id.trim().toLowerCase();
}
