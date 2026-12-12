import { Result } from 'src/shared/result';
import { DomainError } from '../errors/domain.error';
import { PaymentErrors } from '../errors/payment.errors';
import { MAX_COP_AMOUNT, isIntegerAmount } from '../value-objects/money.vo';
import { PaymentMethodEnum } from './sale.entity';

/**
 * Entidad de dominio `Payment` (pago / abono recibido por una venta).
 *
 * Invariantes:
 * - `saleId`, `cashRegisterId` y `userId`: UUID canónicos obligatorios.
 *   `cashRegisterId` es la caja ABIERTA en el momento del pago (un abono a
 *   plazos puede caer en una caja distinta a la de la venta).
 * - `amount`: entero positivo en pesos colombianos (COP), sin centavos, entre
 *   1 y `MAX_COP_AMOUNT`. Que no supere el saldo pendiente lo valida la venta
 *   (`Sale.registerPayment`), no el pago.
 * - `method`: siempre un valor de `PaymentMethodEnum`.
 *   New payments only accept `ACCEPTED_NEW_PAYMENT_METHODS` (CASH, TRANSFER);
 *   historical CARD rows are still rehydrated by `fromPersistence`.
 *
 * La entidad es inmutable: no expone mutaciones (un pago registrado no se
 * edita; si fuera necesario revertirlo se haría con otro movimiento).
 */
/** Methods a NEW payment may use. `CARD` is kept only for historical rows. */
export const ACCEPTED_NEW_PAYMENT_METHODS: readonly PaymentMethodEnum[] = [
  PaymentMethodEnum.CASH,
  PaymentMethodEnum.TRANSFER,
];

export class Payment {
  private static readonly MIN_AMOUNT = 1;

  /** Máximo monetario permitido en COP. */
  private static readonly MAX_AMOUNT = MAX_COP_AMOUNT;

  /** UUID canónico, independiente de la versión. */
  private static readonly UUID_PATTERN =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  private constructor(
    private readonly _id: string | null,
    private readonly _saleId: string,
    private readonly _cashRegisterId: string,
    private readonly _userId: string,
    private readonly _amount: number,
    private readonly _method: PaymentMethodEnum,
    private readonly _createdAt: Date | null,
    private readonly _updatedAt: Date | null,
  ) {}

  // ==========================================================================
  // Validaciones / normalización
  // ==========================================================================

  private static validateUuid(
    value: unknown,
    field: 'saleId' | 'cashRegisterId' | 'userId',
  ): Result<string, DomainError> {
    if (typeof value !== 'string') {
      return Result.fail(
        DomainError.validation(
          `El identificador (${field}) debe ser una cadena de texto`,
          { field, receivedType: typeof value },
        ),
      );
    }

    const normalized = value.trim().toLowerCase();

    if (!Payment.UUID_PATTERN.test(normalized)) {
      return Result.fail(
        DomainError.validation(
          `El identificador (${field}) no es un UUID válido`,
          { field },
        ),
      );
    }

    return Result.ok(normalized);
  }

  /**
   * Valida el monto como entero en COP. No se redondea en silencio: un
   * redondeo implícito en dinero es una pérdida/ganancia invisible.
   */
  private static validateAmount(value: unknown): Result<number, DomainError> {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      return Result.fail(
        DomainError.invalidAmount(
          'El monto del pago debe ser un número válido',
          {
            field: 'amount',
            receivedType: typeof value,
          },
        ),
      );
    }

    if (value < Payment.MIN_AMOUNT || value > Payment.MAX_AMOUNT) {
      return Result.fail(
        DomainError.invalidAmount(
          `El monto del pago debe estar entre ${Payment.MIN_AMOUNT} y ${Payment.MAX_AMOUNT}`,
          { field: 'amount', min: Payment.MIN_AMOUNT, max: Payment.MAX_AMOUNT },
        ),
      );
    }

    if (!isIntegerAmount(value)) {
      return Result.fail(
        DomainError.invalidAmount(
          'El monto del pago debe ser un número entero en pesos, sin centavos',
          { field: 'amount', received: value },
        ),
      );
    }

    return Result.ok(value);
  }

  private static validateMethod(
    value: unknown,
  ): Result<PaymentMethodEnum, DomainError> {
    if (
      typeof value !== 'string' ||
      !Object.values(PaymentMethodEnum).includes(value as PaymentMethodEnum)
    ) {
      return Result.fail(
        DomainError.validation('El medio de pago no es válido', {
          field: 'method',
          received: value,
        }),
      );
    }

    return Result.ok(value as PaymentMethodEnum);
  }

  /**
   * Business rule for NEW payments (installments and the payments recorded
   * with a sale): only `ACCEPTED_NEW_PAYMENT_METHODS`. Never applied when
   * rehydrating, so historical CARD payments keep loading and summing.
   */
  static validateNewPaymentMethod(
    value: unknown,
  ): Result<PaymentMethodEnum, DomainError> {
    const methodResult = Payment.validateMethod(value);
    if (methodResult.isFailure()) {
      return methodResult;
    }

    const method = methodResult.getValue();
    if (!ACCEPTED_NEW_PAYMENT_METHODS.includes(method)) {
      return Result.fail(
        PaymentErrors.methodNotAccepted(method, ACCEPTED_NEW_PAYMENT_METHODS),
      );
    }

    return Result.ok(method);
  }

  // ==========================================================================
  // Construcción
  // ==========================================================================

  static create(props: {
    saleId: string;
    cashRegisterId: string;
    userId: string;
    amount: number;
    method: PaymentMethodEnum;
  }): Result<Payment, DomainError> {
    const saleIdResult = Payment.validateUuid(props.saleId, 'saleId');
    if (saleIdResult.isFailure()) {
      return Result.fail(saleIdResult.getError());
    }

    const cashRegisterIdResult = Payment.validateUuid(
      props.cashRegisterId,
      'cashRegisterId',
    );
    if (cashRegisterIdResult.isFailure()) {
      return Result.fail(cashRegisterIdResult.getError());
    }

    const userIdResult = Payment.validateUuid(props.userId, 'userId');
    if (userIdResult.isFailure()) {
      return Result.fail(userIdResult.getError());
    }

    const amountResult = Payment.validateAmount(props.amount);
    if (amountResult.isFailure()) {
      return Result.fail(amountResult.getError());
    }

    const methodResult = Payment.validateNewPaymentMethod(props.method);
    if (methodResult.isFailure()) {
      return Result.fail(methodResult.getError());
    }

    return Result.ok(
      new Payment(
        null,
        saleIdResult.getValue(),
        cashRegisterIdResult.getValue(),
        userIdResult.getValue(),
        amountResult.getValue(),
        methodResult.getValue(),
        null,
        null,
      ),
    );
  }

  /** Frontera de confianza: reconstruye sin revalidar. */
  static fromPersistence(props: {
    id: string;
    saleId: string;
    cashRegisterId: string;
    userId: string;
    amount: number;
    method: PaymentMethodEnum;
    createdAt: Date;
    updatedAt: Date;
  }): Payment {
    return new Payment(
      props.id,
      props.saleId,
      props.cashRegisterId,
      props.userId,
      props.amount,
      props.method,
      props.createdAt,
      props.updatedAt,
    );
  }

  // ==========================================================================
  // Consultas
  // ==========================================================================

  isPersisted(): boolean {
    return this._id !== null;
  }

  equals(other: Payment | null | undefined): boolean {
    if (!other) return false;
    if (this._id === null || other._id === null) return false;
    return this._id === other._id;
  }

  // ==========================================================================
  // Getters (solo lectura; las fechas se devuelven como copia)
  // ==========================================================================

  get id(): string | null {
    return this._id;
  }

  get saleId(): string {
    return this._saleId;
  }

  get cashRegisterId(): string {
    return this._cashRegisterId;
  }

  get userId(): string {
    return this._userId;
  }

  get amount(): number {
    return this._amount;
  }

  get method(): PaymentMethodEnum {
    return this._method;
  }

  get createdAt(): Date | null {
    return this._createdAt ? new Date(this._createdAt) : null;
  }

  get updatedAt(): Date | null {
    return this._updatedAt ? new Date(this._updatedAt) : null;
  }
}
