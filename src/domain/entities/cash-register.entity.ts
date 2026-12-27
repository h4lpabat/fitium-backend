import { Result } from 'src/shared/result';
import { MAX_COP_AMOUNT, isIntegerAmount } from '../value-objects/money.vo';
import { DomainError } from '../errors/domain.error';

export enum CashRegisterStatusEnum {
  OPEN = 'OPEN',
  CLOSED = 'CLOSED',
}

/**
 * Entidad de dominio `CashRegister` (caja).
 *
 * Invariantes:
 * - `openedById` / `closedById`: UUID canónico.
 * - `initialAmount`, `expectedAmount`, `countedAmount`: enteros no negativos en
 *   pesos colombianos (COP), sin centavos y dentro del rango monetario.
 * - `status`: nunca `null`; nace `OPEN` y solo pasa a `CLOSED` una vez.
 * - `closedAt`: se asigna al cerrar; no puede existir una caja `CLOSED`
 *   sin fecha de cierre ni responsable.
 * - `expectedAmount`: debe fijarse antes de cerrar (ventas/pagos en efectivo);
 *   si no se conoce, queda `null` en lugar de inventarse un valor.
 *
 * La entidad es inmutable: cada mutación devuelve una nueva instancia.
 */
export class CashRegister {
  private static readonly MIN_AMOUNT = 0;

  /** Máximo monetario permitido en COP. */
  private static readonly MAX_AMOUNT = MAX_COP_AMOUNT;

  private static readonly UUID_PATTERN =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  private constructor(
    private readonly _id: string | null,
    private readonly _registerNumber: number | null,
    private readonly _openedById: string,
    private readonly _closedById: string | null,
    private readonly _openedAt: Date | null,
    private readonly _closedAt: Date | null,
    private readonly _initialAmount: number,
    private readonly _expectedAmount: number | null,
    private readonly _countedAmount: number | null,
    private readonly _status: CashRegisterStatusEnum,
    private readonly _createdAt: Date | null,
    private readonly _updatedAt: Date | null,
  ) {}

  // ==========================================================================
  // Validaciones
  // ==========================================================================

  /**
   * El chequeo de tipo va primero. En la versión anterior no había
   * `Number.isFinite`, por lo que `NaN` e `Infinity` pasaban los comparadores
   * (`NaN < 0` es `false`).
   */
  private static validateAmount(
    value: unknown,
    field: 'initialAmount' | 'expectedAmount' | 'countedAmount',
    label: string,
  ): Result<number, DomainError> {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      return Result.fail(
        DomainError.invalidAmount(`${label} debe ser un número válido`, {
          field,
          receivedType: typeof value,
        }),
      );
    }

    if (value < CashRegister.MIN_AMOUNT || value > CashRegister.MAX_AMOUNT) {
      return Result.fail(
        DomainError.invalidAmount(
          `${label} debe estar entre ${CashRegister.MIN_AMOUNT} y ${CashRegister.MAX_AMOUNT}`,
          {
            field,
            min: CashRegister.MIN_AMOUNT,
            max: CashRegister.MAX_AMOUNT,
          },
        ),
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

  private static validateUserId(
    value: unknown,
    field: 'openedById' | 'closedById',
  ): Result<string, DomainError> {
    if (typeof value !== 'string') {
      return Result.fail(
        DomainError.validation(
          `El identificador de usuario (${field}) debe ser una cadena de texto`,
          { field, receivedType: typeof value },
        ),
      );
    }

    const normalized = value.trim().toLowerCase();

    if (!CashRegister.UUID_PATTERN.test(normalized)) {
      return Result.fail(
        DomainError.validation(
          `El identificador de usuario (${field}) no es un UUID válido`,
          { field },
        ),
      );
    }

    return Result.ok(normalized);
  }

  // ==========================================================================
  // Construcción
  // ==========================================================================

  static create(props: {
    openedById: string;
    initialAmount: number;
  }): Result<CashRegister, DomainError> {
    const openedByIdResult = CashRegister.validateUserId(
      props.openedById,
      'openedById',
    );
    if (openedByIdResult.isFailure()) {
      return Result.fail(openedByIdResult.getError());
    }

    const initialAmountResult = CashRegister.validateAmount(
      props.initialAmount,
      'initialAmount',
      'El monto inicial',
    );
    if (initialAmountResult.isFailure()) {
      return Result.fail(initialAmountResult.getError());
    }

    return Result.ok(
      new CashRegister(
        null,
        null,
        openedByIdResult.getValue(),
        null,
        new Date(),
        null,
        initialAmountResult.getValue(),
        null,
        null,
        CashRegisterStatusEnum.OPEN,
        null,
        null,
      ),
    );
  }

  /** Frontera de confianza: reconstruye sin revalidar. */
  static fromPersistence(props: {
    id: string;
    registerNumber: number;
    openedById: string;
    closedById: string | null;
    openedAt: Date;
    closedAt: Date | null;
    initialAmount: number;
    expectedAmount: number | null;
    countedAmount: number | null;
    status: CashRegisterStatusEnum;
    createdAt: Date;
    updatedAt: Date;
  }): CashRegister {
    return new CashRegister(
      props.id,
      props.registerNumber,
      props.openedById,
      props.closedById,
      props.openedAt,
      props.closedAt,
      props.initialAmount,
      props.expectedAmount,
      props.countedAmount,
      props.status,
      props.createdAt,
      props.updatedAt,
    );
  }

  // ==========================================================================
  // Mutaciones (inmutables)
  // ==========================================================================

  /**
   * Fija el monto esperado (inicial + ventas en efectivo - pagos en efectivo).
   * Lo calcula la capa que conoce los movimientos; la entidad solo lo valida.
   * Debe llamarse antes de `close()`.
   */
  setExpectedAmount(
    expectedAmount: number | null,
  ): Result<CashRegister, DomainError> {
    if (this._status !== CashRegisterStatusEnum.OPEN) {
      return Result.fail(
        DomainError.invalidState(
          'No se puede modificar el monto esperado de una caja cerrada',
          { status: this._status },
        ),
      );
    }

    if (expectedAmount === null) {
      return Result.ok(
        this.copyWith({ expectedAmount: null, updatedAt: new Date() }),
      );
    }

    const result = CashRegister.validateAmount(
      expectedAmount,
      'expectedAmount',
      'El monto esperado',
    );
    if (result.isFailure()) return Result.fail(result.getError());

    return Result.ok(
      this.copyWith({
        expectedAmount: result.getValue(),
        updatedAt: new Date(),
      }),
    );
  }

  /**
   * Cierra la caja una única vez.
   *
   * Antes existían `changeClosedById` y `changeCountedAmount` por separado:
   * se podía cerrar dos veces, no se seteaba `closedAt` ni `status`, y no se
   * validaba el estado. Ahora la transición es atómica y explícita.
   */
  close(props: {
    closedById: string;
    countedAmount: number;
    expectedAmount?: number | null;
  }): Result<CashRegister, DomainError> {
    if (this._status !== CashRegisterStatusEnum.OPEN) {
      return Result.fail(
        DomainError.invalidState('La caja ya está cerrada', {
          field: 'status',
          status: this._status,
        }),
      );
    }

    const closedByIdResult = CashRegister.validateUserId(
      props.closedById,
      'closedById',
    );
    if (closedByIdResult.isFailure()) {
      return Result.fail(closedByIdResult.getError());
    }

    const countedAmountResult = CashRegister.validateAmount(
      props.countedAmount,
      'countedAmount',
      'El monto contado',
    );
    if (countedAmountResult.isFailure()) {
      return Result.fail(countedAmountResult.getError());
    }

    let expectedAmount = this._expectedAmount;

    if (props.expectedAmount !== undefined) {
      if (props.expectedAmount === null) {
        expectedAmount = null;
      } else {
        const expectedAmountResult = CashRegister.validateAmount(
          props.expectedAmount,
          'expectedAmount',
          'El monto esperado',
        );
        if (expectedAmountResult.isFailure()) {
          return Result.fail(expectedAmountResult.getError());
        }
        expectedAmount = expectedAmountResult.getValue();
      }
    }

    const closedAt = new Date();

    return Result.ok(
      this.copyWith({
        closedById: closedByIdResult.getValue(),
        closedAt,
        expectedAmount,
        countedAmount: countedAmountResult.getValue(),
        status: CashRegisterStatusEnum.CLOSED,
        updatedAt: closedAt,
      }),
    );
  }

  // ==========================================================================
  // Consultas
  // ==========================================================================

  isPersisted(): boolean {
    return this._id !== null;
  }

  isOpen(): boolean {
    return this._status === CashRegisterStatusEnum.OPEN;
  }

  isClosed(): boolean {
    return this._status === CashRegisterStatusEnum.CLOSED;
  }

  /** Contado - esperado. `null` mientras falte alguno de los dos montos. */
  get difference(): number | null {
    if (this._countedAmount === null || this._expectedAmount === null) {
      return null;
    }

    return this._countedAmount - this._expectedAmount;
  }

  hasDifference(): boolean {
    const difference = this.difference;
    return difference !== null && difference !== 0;
  }

  equals(other: CashRegister | null | undefined): boolean {
    if (!other) return false;
    if (this._id === null || other._id === null) return false;
    return this._id === other._id;
  }

  // ==========================================================================
  // Copia inmutable
  // ==========================================================================

  /**
   * `!== undefined` en lugar de `??`: permite limpiar campos nullable
   * (`closedById`, `closedAt`, `expectedAmount`, `countedAmount`).
   */
  private copyWith(
    props: Partial<{
      id: string;
      openedById: string;
      closedById: string | null;
      openedAt: Date;
      closedAt: Date | null;
      initialAmount: number;
      expectedAmount: number | null;
      countedAmount: number | null;
      status: CashRegisterStatusEnum;
      createdAt: Date;
      updatedAt: Date;
    }>,
  ): CashRegister {
    return new CashRegister(
      props.id !== undefined ? props.id : this._id,
      this._registerNumber,
      props.openedById !== undefined ? props.openedById : this._openedById,
      props.closedById !== undefined ? props.closedById : this._closedById,
      props.openedAt !== undefined ? props.openedAt : this._openedAt,
      props.closedAt !== undefined ? props.closedAt : this._closedAt,
      props.initialAmount !== undefined
        ? props.initialAmount
        : this._initialAmount,
      props.expectedAmount !== undefined
        ? props.expectedAmount
        : this._expectedAmount,
      props.countedAmount !== undefined
        ? props.countedAmount
        : this._countedAmount,
      props.status !== undefined ? props.status : this._status,
      props.createdAt !== undefined ? props.createdAt : this._createdAt,
      props.updatedAt !== undefined ? props.updatedAt : this._updatedAt,
    );
  }

  // ==========================================================================
  // Getters (solo lectura)
  // ==========================================================================

  /** Consecutive number given when the register is stored; `null` until then. */
  get registerNumber(): number | null {
    return this._registerNumber;
  }

  get id(): string | null {
    return this._id;
  }

  get openedById(): string {
    return this._openedById;
  }

  get closedById(): string | null {
    return this._closedById;
  }

  get openedAt(): Date | null {
    return this._openedAt;
  }

  get closedAt(): Date | null {
    return this._closedAt;
  }

  get initialAmount(): number {
    return this._initialAmount;
  }

  get expectedAmount(): number | null {
    return this._expectedAmount;
  }

  get countedAmount(): number | null {
    return this._countedAmount;
  }

  get status(): CashRegisterStatusEnum {
    return this._status;
  }

  get createdAt(): Date | null {
    return this._createdAt;
  }

  get updatedAt(): Date | null {
    return this._updatedAt;
  }
}
