import { Result } from 'src/shared/result';
import { isIntegerAmount } from '../value-objects/money.vo';
import { DomainError } from '../errors/domain.error';

/**
 * Entidad de dominio `MembershipPlan`.
 *
 * Invariantes que se garantizan en la construcción y en cada mutación:
 * - `name`: 3–80 caracteres (alineado con `VarChar(80)`), normalizado a NFC,
 *   sin caracteres de control ni invisibles, sin espacios repetidos y con un
 *   allowlist de caracteres seguros. Debe contener al menos una letra o dígito.
 * - `price`: entero en pesos colombianos (COP), sin centavos, entre
 *   `MIN_PRICE` y `MAX_PRICE` (no se redondea en silencio).
 * - Exactamente una duración: `durationDays` XOR `durationMonths`.
 *   Días: entero 1–365. Meses: entero 1–12.
 * - `isActive`: siempre booleano; todo plan nace activo.
 *
 * La entidad es inmutable: cada mutación devuelve una nueva instancia, no
 * modifica la actual. No conoce Prisma, HTTP ni DTOs.
 */
export class MembershipPlan {
  /** Longitud mínima del nombre (en code points, no unidades UTF-16). */
  private static readonly MIN_NAME_LENGTH = 3;

  /** Longitud máxima del nombre. Coincide con `name VarChar(80)` del schema. */
  private static readonly MAX_NAME_LENGTH = 80;

  /** Precio mínimo permitido (regla de negocio actual). */
  private static readonly MIN_PRICE = 3_000;

  /** Precio máximo permitido (regla de negocio actual). */
  private static readonly MAX_PRICE = 1_500_000;

  private static readonly MIN_DURATION_DAYS = 1;
  private static readonly MAX_DURATION_DAYS = 365;
  private static readonly MIN_DURATION_MONTHS = 1;
  private static readonly MAX_DURATION_MONTHS = 12;

  /** Caracteres de control: evitan inyección de líneas en logs y datos corruptos. */
  private static readonly CONTROL_CHARS = /[\u0000-\u001F\u007F]/;

  /** Zero-width y controles bidireccionales: se usan para suplantar texto. */
  private static readonly INVISIBLE_CHARS =
    /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/;

  /**
   * Allowlist para el nombre: letras Unicode, dígitos, espacio y símbolos
   * habituales en planes ("2 Weeks", "Plan 30 días", "Mensual (1 mes)").
   */
  private static readonly NAME_ALLOWED_PATTERN =
    /^[\p{L}\p{N} .,'()\/#%+&°_\-]+$/u;

  /** Impide nombres compuestos solo por símbolos ("---", "..."). */
  private static readonly HAS_LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

  private constructor(
    private readonly _id: string | null,
    private readonly _name: string,
    private readonly _durationDays: number | null,
    private readonly _durationMonths: number | null,
    private readonly _price: number,
    private readonly _isActive: boolean,
    private readonly _createdAt: Date | null,
    private readonly _updatedAt: Date | null,
  ) {}

  private static normalizeName(name: unknown): Result<string, DomainError> {
    if (typeof name !== 'string') {
      return Result.fail(
        DomainError.validation(
          'El nombre del plan debe ser una cadena de texto',
          { field: 'name', receivedType: typeof name },
        ),
      );
    }

    if (MembershipPlan.CONTROL_CHARS.test(name)) {
      return Result.fail(
        DomainError.validation(
          'El nombre del plan contiene caracteres de control no permitidos',
          { field: 'name' },
        ),
      );
    }

    if (MembershipPlan.INVISIBLE_CHARS.test(name)) {
      return Result.fail(
        DomainError.validation(
          'El nombre del plan contiene caracteres invisibles no permitidos',
          { field: 'name' },
        ),
      );
    }

    // NFC evita duplicados por caracteres visualmente idénticos.
    // \s+ colapsa tabs, saltos y espacios repetidos en un único espacio.
    const normalized = name.normalize('NFC').replace(/\s+/g, ' ').trim();

    if (normalized.length === 0) {
      return Result.fail(
        DomainError.validation('El nombre del plan es obligatorio', {
          field: 'name',
        }),
      );
    }

    // Contar code points, no unidades UTF-16: un emoji no cuenta como 2.
    const length = [...normalized].length;

    if (length < MembershipPlan.MIN_NAME_LENGTH) {
      return Result.fail(
        DomainError.validation(
          `El nombre del plan debe tener al menos ${MembershipPlan.MIN_NAME_LENGTH} caracteres`,
          {
            field: 'name',
            min: MembershipPlan.MIN_NAME_LENGTH,
            received: length,
          },
        ),
      );
    }

    if (length > MembershipPlan.MAX_NAME_LENGTH) {
      return Result.fail(
        DomainError.validation(
          `El nombre del plan no puede superar los ${MembershipPlan.MAX_NAME_LENGTH} caracteres`,
          {
            field: 'name',
            max: MembershipPlan.MAX_NAME_LENGTH,
            received: length,
          },
        ),
      );
    }

    if (!MembershipPlan.HAS_LETTER_OR_DIGIT.test(normalized)) {
      return Result.fail(
        DomainError.validation(
          'El nombre del plan debe contener al menos una letra o un número',
          { field: 'name' },
        ),
      );
    }

    if (!MembershipPlan.NAME_ALLOWED_PATTERN.test(normalized)) {
      return Result.fail(
        DomainError.validation(
          'El nombre del plan contiene caracteres no permitidos',
          { field: 'name' },
        ),
      );
    }

    return Result.ok(normalized);
  }

  private static validateDurationDays(
    days: unknown,
  ): Result<number, DomainError> {
    if (typeof days !== 'number' || !Number.isFinite(days)) {
      return Result.fail(
        DomainError.validation('El número de días debe ser un número válido', {
          field: 'durationDays',
          receivedType: typeof days,
        }),
      );
    }

    if (!Number.isInteger(days)) {
      return Result.fail(
        DomainError.validation(
          'La duración en días debe ser un número entero',
          { field: 'durationDays', received: days },
        ),
      );
    }

    if (
      days < MembershipPlan.MIN_DURATION_DAYS ||
      days > MembershipPlan.MAX_DURATION_DAYS
    ) {
      return Result.fail(
        DomainError.validation(
          `La duración en días debe estar entre ${MembershipPlan.MIN_DURATION_DAYS} y ${MembershipPlan.MAX_DURATION_DAYS}`,
          {
            field: 'durationDays',
            min: MembershipPlan.MIN_DURATION_DAYS,
            max: MembershipPlan.MAX_DURATION_DAYS,
            received: days,
          },
        ),
      );
    }

    return Result.ok(days);
  }

  private static validateDurationMonths(
    months: unknown,
  ): Result<number, DomainError> {
    if (typeof months !== 'number' || !Number.isFinite(months)) {
      return Result.fail(
        DomainError.validation('El número de meses debe ser un número válido', {
          field: 'durationMonths',
          receivedType: typeof months,
        }),
      );
    }

    if (!Number.isInteger(months)) {
      return Result.fail(
        DomainError.validation(
          'La duración en meses debe ser un número entero',
          { field: 'durationMonths', received: months },
        ),
      );
    }

    if (
      months < MembershipPlan.MIN_DURATION_MONTHS ||
      months > MembershipPlan.MAX_DURATION_MONTHS
    ) {
      return Result.fail(
        DomainError.validation(
          `La duración en meses debe estar entre ${MembershipPlan.MIN_DURATION_MONTHS} y ${MembershipPlan.MAX_DURATION_MONTHS}`,
          {
            field: 'durationMonths',
            min: MembershipPlan.MIN_DURATION_MONTHS,
            max: MembershipPlan.MAX_DURATION_MONTHS,
            received: months,
          },
        ),
      );
    }

    return Result.ok(months);
  }

  /**
   * Valida el precio como entero en pesos colombianos (COP).
   *
   * No se permiten centavos ni se redondea en silencio: un redondeo implícito
   * en dinero es una pérdida/ganancia invisible.
   */
  private static validatePrice(price: unknown): Result<number, DomainError> {
    if (typeof price !== 'number' || !Number.isFinite(price)) {
      return Result.fail(
        DomainError.invalidAmount('El precio debe ser un número válido', {
          field: 'price',
          receivedType: typeof price,
        }),
      );
    }

    if (price < MembershipPlan.MIN_PRICE || price > MembershipPlan.MAX_PRICE) {
      return Result.fail(
        DomainError.invalidAmount(
          `El precio debe estar entre ${MembershipPlan.MIN_PRICE} y ${MembershipPlan.MAX_PRICE}`,
          {
            field: 'price',
            min: MembershipPlan.MIN_PRICE,
            max: MembershipPlan.MAX_PRICE,
            received: price,
          },
        ),
      );
    }

    if (!isIntegerAmount(price)) {
      return Result.fail(
        DomainError.invalidAmount(
          'El precio debe ser un número entero en pesos, sin centavos',
          { field: 'price', received: price },
        ),
      );
    }

    return Result.ok(price);
  }

  /**
   * Exige exactamente una duración y la normaliza.
   *
   * Antes se permitía enviar días y meses a la vez, y los valores se guardaban
   * sin validar. También se rechazaba `durationMonths = 1` por un off-by-one.
   */
  private static normalizeDurations(props: {
    durationDays?: number | null;
    durationMonths?: number | null;
  }): Result<
    { durationDays: number | null; durationMonths: number | null },
    DomainError
  > {
    const hasDays =
      props.durationDays !== null && props.durationDays !== undefined;
    const hasMonths =
      props.durationMonths !== null && props.durationMonths !== undefined;

    if (hasDays && hasMonths) {
      return Result.fail(
        DomainError.validation(
          'El plan debe tener duración en días o en meses, no ambas',
          { field: 'duration' },
        ),
      );
    }

    if (!hasDays && !hasMonths) {
      return Result.fail(
        DomainError.validation(
          'El plan debe tener una duración en días o en meses',
          { field: 'duration' },
        ),
      );
    }

    if (hasDays) {
      const daysResult = MembershipPlan.validateDurationDays(
        props.durationDays,
      );
      if (daysResult.isFailure()) {
        return Result.fail(daysResult.getError());
      }

      return Result.ok({
        durationDays: daysResult.getValue(),
        durationMonths: null,
      });
    }

    const monthsResult = MembershipPlan.validateDurationMonths(
      props.durationMonths,
    );
    if (monthsResult.isFailure()) {
      return Result.fail(monthsResult.getError());
    }

    return Result.ok({
      durationDays: null,
      durationMonths: monthsResult.getValue(),
    });
  }

  // ==========================================================================
  // Construcción
  // ==========================================================================

  static create(props: {
    name: string;
    durationDays?: number | null;
    durationMonths?: number | null;
    price: number;
  }): Result<MembershipPlan, DomainError> {
    const nameResult = MembershipPlan.normalizeName(props.name);
    if (nameResult.isFailure()) {
      return Result.fail(nameResult.getError());
    }

    const priceResult = MembershipPlan.validatePrice(props.price);
    if (priceResult.isFailure()) {
      return Result.fail(priceResult.getError());
    }

    const durationsResult = MembershipPlan.normalizeDurations({
      durationDays: props.durationDays,
      durationMonths: props.durationMonths,
    });
    if (durationsResult.isFailure()) {
      return Result.fail(durationsResult.getError());
    }

    const { durationDays, durationMonths } = durationsResult.getValue();

    return Result.ok(
      new MembershipPlan(
        null,
        nameResult.getValue(),
        durationDays,
        durationMonths,
        priceResult.getValue(),
        true,
        null,
        null,
      ),
    );
  }

  /**
   * Reconstruye la entidad desde la base de datos.
   *
   * Es una frontera de confianza: no revalida para no penalizar cada lectura.
   * Las duraciones pueden ser `null` porque el schema las declara opcionales.
   */
  static fromPersistence(params: {
    id: string;
    name: string;
    durationDays: number | null;
    durationMonths: number | null;
    price: number;
    isActive: boolean;
    createdAt: Date;
    updatedAt: Date;
  }): MembershipPlan {
    return new MembershipPlan(
      params.id,
      params.name,
      params.durationDays,
      params.durationMonths,
      params.price,
      params.isActive,
      params.createdAt,
      params.updatedAt,
    );
  }

  // ==========================================================================
  // Mutaciones (inmutables)
  // ==========================================================================

  changeName(name: string): Result<MembershipPlan, DomainError> {
    const result = MembershipPlan.normalizeName(name);
    if (result.isFailure()) return Result.fail(result.getError());

    return Result.ok(
      this.copyWith({ name: result.getValue(), updatedAt: new Date() }),
    );
  }

  changePrice(price: number): Result<MembershipPlan, DomainError> {
    const result = MembershipPlan.validatePrice(price);
    if (result.isFailure()) return Result.fail(result.getError());

    return Result.ok(
      this.copyWith({ price: result.getValue(), updatedAt: new Date() }),
    );
  }

  /**
   * Cambia la duración a días y limpia los meses.
   *
   * Limpiar el otro campo es lo que preserva el invariante XOR: de lo
   * contrario un plan podría quedar con ambas duraciones y `Membership`
   * rechazaría su uso al crear la membresía.
   */
  changeDurationDays(days: number): Result<MembershipPlan, DomainError> {
    const result = MembershipPlan.validateDurationDays(days);
    if (result.isFailure()) return Result.fail(result.getError());

    return Result.ok(
      this.copyWith({
        durationDays: result.getValue(),
        durationMonths: null,
        updatedAt: new Date(),
      }),
    );
  }

  /** Cambia la duración a meses y limpia los días (preserva el XOR). */
  changeDurationMonths(months: number): Result<MembershipPlan, DomainError> {
    const result = MembershipPlan.validateDurationMonths(months);
    if (result.isFailure()) return Result.fail(result.getError());

    return Result.ok(
      this.copyWith({
        durationDays: null,
        durationMonths: result.getValue(),
        updatedAt: new Date(),
      }),
    );
  }

  deactivate(): Result<MembershipPlan, DomainError> {
    if (!this._isActive) {
      return Result.fail(
        DomainError.alreadyInactive('El plan ya está desactivado'),
      );
    }

    return Result.ok(this.copyWith({ isActive: false, updatedAt: new Date() }));
  }

  activate(): Result<MembershipPlan, DomainError> {
    if (this._isActive) {
      return Result.fail(DomainError.alreadyActive('El plan ya está activado'));
    }

    return Result.ok(this.copyWith({ isActive: true, updatedAt: new Date() }));
  }

  // ==========================================================================
  // Consultas de estado
  // ==========================================================================

  isPersisted(): boolean {
    return this._id !== null;
  }

  /** Igualdad por identidad de entidad persistida. */
  equals(other: MembershipPlan | null | undefined): boolean {
    if (!other) return false;
    if (this._id === null || other._id === null) return false;
    return this._id === other._id;
  }

  // ==========================================================================
  // Copia inmutable
  // ==========================================================================

  /**
   * Se usa `!== undefined` en lugar de `??` para no perder valores falsy
   * (`false`, `0`) y para que `null` explícito limpie una duración.
   */
  private copyWith(
    params: Partial<{
      id: string;
      name: string;
      durationDays: number | null;
      durationMonths: number | null;
      price: number;
      isActive: boolean;
      createdAt: Date;
      updatedAt: Date;
    }>,
  ): MembershipPlan {
    return new MembershipPlan(
      params.id !== undefined ? params.id : this._id,
      params.name !== undefined ? params.name : this._name,
      params.durationDays !== undefined
        ? params.durationDays
        : this._durationDays,
      params.durationMonths !== undefined
        ? params.durationMonths
        : this._durationMonths,
      params.price !== undefined ? params.price : this._price,
      params.isActive !== undefined ? params.isActive : this._isActive,
      params.createdAt !== undefined ? params.createdAt : this._createdAt,
      params.updatedAt !== undefined ? params.updatedAt : this._updatedAt,
    );
  }

  // ==========================================================================
  // Getters (solo lectura)
  // ==========================================================================

  get id(): string | null {
    return this._id;
  }

  get name(): string {
    return this._name;
  }

  get durationDays(): number | null {
    return this._durationDays;
  }

  get durationMonths(): number | null {
    return this._durationMonths;
  }

  get price(): number {
    return this._price;
  }

  get isActive(): boolean {
    return this._isActive;
  }

  get createdAt(): Date | null {
    return this._createdAt;
  }

  get updatedAt(): Date | null {
    return this._updatedAt;
  }
}
