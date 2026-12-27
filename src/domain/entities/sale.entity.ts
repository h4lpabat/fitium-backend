import { Result } from 'src/shared/result';
import { MAX_COP_AMOUNT, isIntegerAmount } from '../value-objects/money.vo';
import { DomainError } from '../errors/domain.error';

export enum PaymentTypeEnum {
  CASH = 'CASH',
  INSTALLMENTS = 'INSTALLMENTS',
}

/**
 * Medio con el que se recibe un pago (refleja el enum `payment_method`).
 *
 * `CARD` is kept only to read historical payments. New payments accept only
 * `CASH` and `TRANSFER` (HTTP schemas and `Payment.validateNewPaymentMethod`).
 */
export enum PaymentMethodEnum {
  CASH = 'CASH',
  CARD = 'CARD',
  TRANSFER = 'TRANSFER',
}

export enum SaleStatusEnum {
  PAID = 'PAID',
  PENDING = 'PENDING',
  CANCELLED = 'CANCELLED',
}

/**
 * Entidad de dominio `Sale` (venta).
 *
 * Invariantes:
 * - `cashRegisterId` y `userId`: UUID canónicos obligatorios.
 * - `customerId` y `cancelledById`: UUID canónicos opcionales.
 * - `paymentType`: siempre un valor de `PaymentTypeEnum`.
 * - `total`: entero positivo en pesos colombianos (COP), sin centavos y dentro
 *   del rango monetario permitido.
 * - `pendingBalance`: entero no negativo, nunca mayor que `total`, sin centavos.
 * - `status`: nunca `null`.
 *   - `CASH`: el saldo pendiente debe ser 0.
 *   - `PAID`: el saldo pendiente debe ser 0.
 *   - `PENDING`: debe ser a plazos y tener saldo pendiente.
 *   - `CANCELLED`: `cancelledAt`, `cancelledById` y `cancellationReason`
 *     obligatorios; los demás estados no pueden tener datos de cancelación.
 * - `cancelledById` es el UUID del usuario que cancela, no una fecha.
 *
 * La entidad es inmutable: cada mutación devuelve una nueva instancia.
 */
export class Sale {
  private static readonly MIN_TOTAL = 1;

  /** Máximo monetario permitido en COP. */
  private static readonly MAX_AMOUNT = MAX_COP_AMOUNT;

  private static readonly MIN_PAYMENT = 1;

  private static readonly MIN_CANCELLATION_REASON_LENGTH = 3;
  private static readonly MAX_CANCELLATION_REASON_LENGTH = 255;

  /** UUID canónico, independiente de la versión. */
  private static readonly UUID_PATTERN =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  private static readonly CONTROL_CHARS = /[\u0000-\u001F\u007F]/;

  private static readonly INVISIBLE_CHARS =
    /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/;

  private constructor(
    private readonly _id: string | null,
    private readonly _saleNumber: number | null,
    private readonly _cashRegisterId: string,
    private readonly _userId: string,
    private readonly _customerId: string | null,
    private readonly _paymentType: PaymentTypeEnum,
    private readonly _total: number,
    private readonly _pendingBalance: number,
    private readonly _status: SaleStatusEnum,
    private readonly _createdAt: Date | null,
    private readonly _updatedAt: Date | null,
    private readonly _cancelledAt: Date | null,
    private readonly _cancelledById: string | null,
    private readonly _cancellationReason: string | null,
  ) {}

  // ==========================================================================
  // Validaciones / normalización
  // ==========================================================================

  private static validateUuid(
    value: unknown,
    field: 'cashRegisterId' | 'userId' | 'customerId' | 'cancelledById',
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

    if (!Sale.UUID_PATTERN.test(normalized)) {
      return Result.fail(
        DomainError.validation(
          `El identificador (${field}) no es un UUID válido`,
          { field },
        ),
      );
    }

    return Result.ok(normalized);
  }

  private static validateOptionalUuid(
    value: unknown,
    field: 'customerId' | 'cancelledById',
  ): Result<string | null, DomainError> {
    if (value === null || value === undefined) {
      return Result.ok(null);
    }

    // Un campo opcional vacío se interpreta como "sin valor".
    if (typeof value === 'string' && value.trim().length === 0) {
      return Result.ok(null);
    }

    const result = Sale.validateUuid(value, field);

    if (result.isFailure()) {
      return Result.fail(result.getError());
    }

    return Result.ok(result.getValue());
  }

  private static validatePaymentType(
    value: unknown,
  ): Result<PaymentTypeEnum, DomainError> {
    if (
      typeof value !== 'string' ||
      !Object.values(PaymentTypeEnum).includes(value as PaymentTypeEnum)
    ) {
      return Result.fail(
        DomainError.validation('El tipo de pago no es válido', {
          field: 'paymentType',
          received: value,
        }),
      );
    }

    return Result.ok(value as PaymentTypeEnum);
  }

  private static validateStatus(
    value: unknown,
  ): Result<SaleStatusEnum, DomainError> {
    if (
      typeof value !== 'string' ||
      !Object.values(SaleStatusEnum).includes(value as SaleStatusEnum)
    ) {
      return Result.fail(
        DomainError.validation('El estado de la venta no es válido', {
          field: 'status',
          received: value,
        }),
      );
    }

    return Result.ok(value as SaleStatusEnum);
  }

  /**
   * Valida importes como enteros en pesos colombianos (COP).
   *
   * No se permiten centavos ni se redondea en silencio: un redondeo implícito
   * en dinero es una pérdida/ganancia invisible.
   */
  private static validateAmount(
    value: unknown,
    field: 'total' | 'pendingBalance' | 'payment',
    label: string,
    min: number,
    max: number,
  ): Result<number, DomainError> {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      return Result.fail(
        DomainError.invalidAmount(`${label} debe ser un número válido`, {
          field,
          receivedType: typeof value,
        }),
      );
    }

    if (value < min || value > max) {
      return Result.fail(
        DomainError.invalidAmount(`${label} debe estar entre ${min} y ${max}`, {
          field,
          min,
          max,
        }),
      );
    }

    if (!isIntegerAmount(value)) {
      return Result.fail(
        DomainError.invalidAmount(
          `${label} debe ser un número entero en pesos, sin centavos`,
          { field, received: value },
        ),
      );
    }

    return Result.ok(value);
  }

  private static normalizeCancellationReason(
    value: unknown,
  ): Result<string, DomainError> {
    if (typeof value !== 'string') {
      return Result.fail(
        DomainError.validation(
          'El motivo de cancelación debe ser una cadena de texto',
          {
            field: 'cancellationReason',
            receivedType: typeof value,
          },
        ),
      );
    }

    if (Sale.CONTROL_CHARS.test(value)) {
      return Result.fail(
        DomainError.validation(
          'El motivo de cancelación contiene caracteres de control no permitidos',
          { field: 'cancellationReason' },
        ),
      );
    }

    if (Sale.INVISIBLE_CHARS.test(value)) {
      return Result.fail(
        DomainError.validation(
          'El motivo de cancelación contiene caracteres invisibles no permitidos',
          { field: 'cancellationReason' },
        ),
      );
    }

    const normalized = value.normalize('NFC').replace(/\s+/g, ' ').trim();

    if (normalized.length === 0) {
      return Result.fail(
        DomainError.validation('El motivo de cancelación es obligatorio', {
          field: 'cancellationReason',
        }),
      );
    }

    const length = [...normalized].length;

    if (length < Sale.MIN_CANCELLATION_REASON_LENGTH) {
      return Result.fail(
        DomainError.validation(
          `El motivo de cancelación debe tener al menos ${Sale.MIN_CANCELLATION_REASON_LENGTH} caracteres`,
          {
            field: 'cancellationReason',
            min: Sale.MIN_CANCELLATION_REASON_LENGTH,
            received: length,
          },
        ),
      );
    }

    if (length > Sale.MAX_CANCELLATION_REASON_LENGTH) {
      return Result.fail(
        DomainError.validation(
          `El motivo de cancelación no puede superar los ${Sale.MAX_CANCELLATION_REASON_LENGTH} caracteres`,
          {
            field: 'cancellationReason',
            max: Sale.MAX_CANCELLATION_REASON_LENGTH,
            received: length,
          },
        ),
      );
    }

    return Result.ok(normalized);
  }

  private static validateDate(
    value: unknown,
    field: 'cancelledAt',
  ): Result<Date, DomainError> {
    if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
      return Result.fail(
        DomainError.validation(`${field} debe ser una fecha válida`, {
          field,
        }),
      );
    }

    return Result.ok(new Date(value.getTime()));
  }

  private static validateStateConsistency(props: {
    paymentType: PaymentTypeEnum;
    pendingBalance: number;
    status: SaleStatusEnum;
  }): Result<void, DomainError> {
    if (
      props.paymentType === PaymentTypeEnum.CASH &&
      props.pendingBalance !== 0
    ) {
      return Result.fail(
        DomainError.validation(
          'Una venta de contado no puede tener saldo pendiente',
          {
            field: 'pendingBalance',
            paymentType: props.paymentType,
            pendingBalance: props.pendingBalance,
          },
        ),
      );
    }

    if (props.status === SaleStatusEnum.PAID && props.pendingBalance !== 0) {
      return Result.fail(
        DomainError.invalidState(
          'Una venta pagada no puede tener saldo pendiente',
          {
            field: 'status',
            status: props.status,
            pendingBalance: props.pendingBalance,
          },
        ),
      );
    }

    if (props.status === SaleStatusEnum.PENDING && props.pendingBalance <= 0) {
      return Result.fail(
        DomainError.invalidState(
          'Una venta pendiente debe tener saldo pendiente',
          {
            field: 'status',
            status: props.status,
          },
        ),
      );
    }

    if (
      props.status === SaleStatusEnum.PENDING &&
      props.paymentType !== PaymentTypeEnum.INSTALLMENTS
    ) {
      return Result.fail(
        DomainError.validation('Una venta pendiente debe ser a plazos', {
          field: 'paymentType',
          paymentType: props.paymentType,
          status: props.status,
        }),
      );
    }

    return Result.ok<void, DomainError>(undefined);
  }

  // ==========================================================================
  // Construcción
  // ==========================================================================

  static create(props: {
    cashRegisterId: string;
    userId: string;
    customerId?: string | null;
    paymentType: PaymentTypeEnum;
    total: number;
    pendingBalance?: number;
    status?: SaleStatusEnum;
  }): Result<Sale, DomainError> {
    const cashRegisterIdResult = Sale.validateUuid(
      props.cashRegisterId,
      'cashRegisterId',
    );
    if (cashRegisterIdResult.isFailure()) {
      return Result.fail(cashRegisterIdResult.getError());
    }

    const userIdResult = Sale.validateUuid(props.userId, 'userId');
    if (userIdResult.isFailure()) {
      return Result.fail(userIdResult.getError());
    }

    const customerIdResult = Sale.validateOptionalUuid(
      props.customerId,
      'customerId',
    );
    if (customerIdResult.isFailure()) {
      return Result.fail(customerIdResult.getError());
    }

    const paymentTypeResult = Sale.validatePaymentType(props.paymentType);
    if (paymentTypeResult.isFailure()) {
      return Result.fail(paymentTypeResult.getError());
    }

    const totalResult = Sale.validateAmount(
      props.total,
      'total',
      'El total',
      Sale.MIN_TOTAL,
      Sale.MAX_AMOUNT,
    );
    if (totalResult.isFailure()) {
      return Result.fail(totalResult.getError());
    }

    const paymentType = paymentTypeResult.getValue();
    const total = totalResult.getValue();

    // Si no se indica saldo pendiente, una venta a plazos nace debiendo el
    // total; una venta de contado nace pagada.
    const pendingBalanceInput =
      props.pendingBalance !== undefined
        ? props.pendingBalance
        : paymentType === PaymentTypeEnum.INSTALLMENTS
          ? total
          : 0;

    const pendingBalanceResult = Sale.validateAmount(
      pendingBalanceInput,
      'pendingBalance',
      'El saldo pendiente',
      0,
      total,
    );
    if (pendingBalanceResult.isFailure()) {
      return Result.fail(pendingBalanceResult.getError());
    }

    const pendingBalance = pendingBalanceResult.getValue();

    let status: SaleStatusEnum;

    if (props.status === undefined) {
      status =
        pendingBalance === 0 ? SaleStatusEnum.PAID : SaleStatusEnum.PENDING;
    } else {
      const statusResult = Sale.validateStatus(props.status);
      if (statusResult.isFailure()) {
        return Result.fail(statusResult.getError());
      }

      status = statusResult.getValue();

      if (status === SaleStatusEnum.CANCELLED) {
        return Result.fail(
          DomainError.validation('Una venta nueva no puede crearse cancelada', {
            field: 'status',
            status,
          }),
        );
      }
    }

    const consistencyResult = Sale.validateStateConsistency({
      paymentType,
      pendingBalance,
      status,
    });
    if (consistencyResult.isFailure()) {
      return Result.fail(consistencyResult.getError());
    }

    return Result.ok(
      new Sale(
        null,
        null,
        cashRegisterIdResult.getValue(),
        userIdResult.getValue(),
        customerIdResult.getValue(),
        paymentType,
        total,
        pendingBalance,
        status,
        null,
        null,
        null,
        null,
        null,
      ),
    );
  }

  /** Frontera de confianza: reconstruye sin revalidar. */
  static fromPersistence(props: {
    id: string;
    saleNumber: number;
    cashRegisterId: string;
    userId: string;
    customerId: string | null;
    paymentType: PaymentTypeEnum;
    total: number;
    pendingBalance: number;
    status: SaleStatusEnum;
    createdAt: Date;
    updatedAt: Date;
    cancelledAt: Date | null;
    cancelledById: string | null;
    cancellationReason: string | null;
  }): Sale {
    return new Sale(
      props.id,
      props.saleNumber,
      props.cashRegisterId,
      props.userId,
      props.customerId,
      props.paymentType,
      props.total,
      props.pendingBalance,
      props.status,
      props.createdAt,
      props.updatedAt,
      props.cancelledAt,
      props.cancelledById,
      props.cancellationReason,
    );
  }

  // ==========================================================================
  // Mutaciones (inmutables)
  // ==========================================================================

  /**
   * Cancela una venta que no esté cancelada previamente.
   *
   * El saldo pendiente se conserva como parte del historial; la venta deja de
   * ser `PENDING` y pasa a `CANCELLED`.
   */
  cancel(props: {
    cancelledById: string;
    cancellationReason?: string;
    reason?: string;
    cancelledAt?: Date;
  }): Result<Sale, DomainError> {
    if (this._status === SaleStatusEnum.CANCELLED) {
      return Result.fail(
        DomainError.invalidState('La venta ya está cancelada', {
          field: 'status',
          status: this._status,
        }),
      );
    }

    const cancelledByIdResult = Sale.validateUuid(
      props.cancelledById,
      'cancelledById',
    );
    if (cancelledByIdResult.isFailure()) {
      return Result.fail(cancelledByIdResult.getError());
    }

    const reasonInput =
      props.cancellationReason !== undefined
        ? props.cancellationReason
        : props.reason;

    const reasonResult = Sale.normalizeCancellationReason(reasonInput);
    if (reasonResult.isFailure()) {
      return Result.fail(reasonResult.getError());
    }

    let cancelledAt = new Date();

    if (props.cancelledAt !== undefined) {
      const cancelledAtResult = Sale.validateDate(
        props.cancelledAt,
        'cancelledAt',
      );
      if (cancelledAtResult.isFailure()) {
        return Result.fail(cancelledAtResult.getError());
      }

      cancelledAt = cancelledAtResult.getValue();
    }

    return Result.ok(
      this.copyWith({
        status: SaleStatusEnum.CANCELLED,
        cancelledAt,
        cancelledById: cancelledByIdResult.getValue(),
        cancellationReason: reasonResult.getValue(),
        updatedAt: cancelledAt,
      }),
    );
  }

  /**
   * Registra un pago parcial o total sobre una venta a plazos pendiente.
   * Cuando el saldo llega a 0, la venta pasa a `PAID`.
   */
  registerPayment(amount: number): Result<Sale, DomainError> {
    if (this._status === SaleStatusEnum.CANCELLED) {
      return Result.fail(
        DomainError.invalidState(
          'No se puede registrar un pago en una venta cancelada',
          { field: 'status', status: this._status },
        ),
      );
    }

    if (this._status === SaleStatusEnum.PAID || this._pendingBalance <= 0) {
      return Result.fail(
        DomainError.invalidState('La venta ya está pagada', {
          field: 'pendingBalance',
          pendingBalance: this._pendingBalance,
        }),
      );
    }

    const amountResult = Sale.validateAmount(
      amount,
      'payment',
      'El monto del pago',
      Sale.MIN_PAYMENT,
      this._pendingBalance,
    );
    if (amountResult.isFailure()) {
      return Result.fail(amountResult.getError());
    }

    const pendingBalance = this._pendingBalance - amountResult.getValue();

    return Result.ok(
      this.copyWith({
        pendingBalance,
        status:
          pendingBalance === 0 ? SaleStatusEnum.PAID : SaleStatusEnum.PENDING,
        updatedAt: new Date(),
      }),
    );
  }

  // ==========================================================================
  // Consultas
  // ==========================================================================

  isPersisted(): boolean {
    return this._id !== null;
  }

  isPaid(): boolean {
    return this._status === SaleStatusEnum.PAID;
  }

  isPending(): boolean {
    return this._status === SaleStatusEnum.PENDING;
  }

  isCancelled(): boolean {
    return this._status === SaleStatusEnum.CANCELLED;
  }

  canBeCancelled(): boolean {
    return this._status !== SaleStatusEnum.CANCELLED;
  }

  hasPendingBalance(): boolean {
    return this._pendingBalance > 0;
  }

  /** Importe efectivamente pagado (total - saldo pendiente). */
  get paidAmount(): number {
    return this._total - this._pendingBalance;
  }

  equals(other: Sale | null | undefined): boolean {
    if (!other) return false;
    if (this._id === null || other._id === null) return false;
    return this._id === other._id;
  }

  // ==========================================================================
  // Copia inmutable
  // ==========================================================================

  /**
   * `!== undefined` en lugar de `??`: permite limpiar campos nullable.
   */
  private copyWith(
    props: Partial<{
      id: string | null;
      cashRegisterId: string;
      userId: string;
      customerId: string | null;
      paymentType: PaymentTypeEnum;
      total: number;
      pendingBalance: number;
      status: SaleStatusEnum;
      createdAt: Date | null;
      updatedAt: Date | null;
      cancelledAt: Date | null;
      cancelledById: string | null;
      cancellationReason: string | null;
    }>,
  ): Sale {
    return new Sale(
      props.id !== undefined ? props.id : this._id,
      this._saleNumber,
      props.cashRegisterId !== undefined
        ? props.cashRegisterId
        : this._cashRegisterId,
      props.userId !== undefined ? props.userId : this._userId,
      props.customerId !== undefined ? props.customerId : this._customerId,
      props.paymentType !== undefined ? props.paymentType : this._paymentType,
      props.total !== undefined ? props.total : this._total,
      props.pendingBalance !== undefined
        ? props.pendingBalance
        : this._pendingBalance,
      props.status !== undefined ? props.status : this._status,
      props.createdAt !== undefined ? props.createdAt : this._createdAt,
      props.updatedAt !== undefined ? props.updatedAt : this._updatedAt,
      props.cancelledAt !== undefined ? props.cancelledAt : this._cancelledAt,
      props.cancelledById !== undefined
        ? props.cancelledById
        : this._cancelledById,
      props.cancellationReason !== undefined
        ? props.cancellationReason
        : this._cancellationReason,
    );
  }

  // ==========================================================================
  // Getters (solo lectura; las fechas se devuelven como copia)
  // ==========================================================================

  /** Consecutive number given when the sale is stored; `null` until then. */
  get saleNumber(): number | null {
    return this._saleNumber;
  }

  get id(): string | null {
    return this._id;
  }

  get cashRegisterId(): string {
    return this._cashRegisterId;
  }

  get userId(): string {
    return this._userId;
  }

  get customerId(): string | null {
    return this._customerId;
  }

  get paymentType(): PaymentTypeEnum {
    return this._paymentType;
  }

  get total(): number {
    return this._total;
  }

  get pendingBalance(): number {
    return this._pendingBalance;
  }

  get status(): SaleStatusEnum {
    return this._status;
  }

  get createdAt(): Date | null {
    return this._createdAt ? new Date(this._createdAt) : null;
  }

  get updatedAt(): Date | null {
    return this._updatedAt ? new Date(this._updatedAt) : null;
  }

  get cancelledAt(): Date | null {
    return this._cancelledAt ? new Date(this._cancelledAt) : null;
  }

  get cancelledById(): string | null {
    return this._cancelledById;
  }

  get cancellationReason(): string | null {
    return this._cancellationReason;
  }
}
