import { Result } from 'src/shared/result';
import { bogotaToday } from 'src/shared/bogota-date';
import { MembershipStatusEnum } from '../enums/membership-status.enum';
import { DomainError } from '../errors/domain.error';

const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Entidad de dominio `Membership`.
 *
 * Invariantes:
 * - `customerId`, `planId`, `saleId` y `createdBy` (si existe): UUID canónicos.
 * - `startDate` / `endDate`: fechas válidas normalizadas a calendario UTC
 *   (00:00Z), porque Prisma las persiste como `@db.Date`.
 * - `endDate` es **exclusiva**: la membresía cubre `[startDate, endDate)`.
 *   Es el mismo criterio que usa el repositorio (`startDate <= hoy < endDate`).
 * - Exactamente una duración: `durationDays` XOR `durationMonths`.
 *   Días: entero 1–365. Meses: entero 1–12.
 * - `status` nunca es `null`; nace `ACTIVE` y solo cambia mediante
 *   `cancel()` / `expire()` con transiciones válidas.
 *
 * La entidad es inmutable: cada mutación devuelve una nueva instancia.
 */
export class Membership {
  private static readonly MIN_DURATION_DAYS = 1;
  private static readonly MAX_DURATION_DAYS = 365;
  private static readonly MIN_DURATION_MONTHS = 1;
  private static readonly MAX_DURATION_MONTHS = 12;

  private static readonly UUID_PATTERN =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  private constructor(
    private readonly _id: string | null,
    private readonly _customerId: string,
    private readonly _planId: string,
    private readonly _saleId: string,
    private readonly _startDate: Date,
    private readonly _endDate: Date,
    private readonly _status: MembershipStatusEnum,
    private readonly _createdAt: Date | null,
    private readonly _updatedAt: Date | null,
  ) {}

  // ==========================================================================
  // Validaciones
  // ==========================================================================

  private static validateUuid(
    value: unknown,
    field: 'customerId' | 'planId' | 'saleId' | 'createdBy',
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

    if (!Membership.UUID_PATTERN.test(normalized)) {
      return Result.fail(
        DomainError.validation(
          `El identificador (${field}) no es un UUID válido`,
          { field },
        ),
      );
    }

    return Result.ok(normalized);
  }

  private static validateDate(
    value: unknown,
    field: 'startDate',
  ): Result<Date, DomainError> {
    if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
      return Result.fail(
        DomainError.validation(`${field} debe ser una fecha válida`, {
          field,
        }),
      );
    }

    return Result.ok(Membership.toCalendarDate(value));
  }

  /**
   * Normaliza a fecha de calendario UTC (00:00Z).
   *
   * Convención del dominio: una fecha de membresía representa un día, no un
   * instante. El llamador debe enviar la fecha calendario deseada (por
   * ejemplo `new Date(Date.UTC(y, m, d))`); no se interpreta la hora local
   * del servidor para evitar resultados distintos según el despliegue.
   */
  private static toCalendarDate(date: Date): Date {
    return new Date(
      Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
    );
  }

  /**
   * Valida que venga exactamente una duración y la devuelve normalizada.
   *
   * Antes se permitía mandar días y meses a la vez, y los valores nunca se
   * validaban (se guardaban crudos).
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
          'La membresía debe tener duración en días o en meses, no ambas',
          { field: 'duration' },
        ),
      );
    }

    if (!hasDays && !hasMonths) {
      return Result.fail(
        DomainError.validation(
          'La membresía debe tener una duración en días o en meses',
          { field: 'duration' },
        ),
      );
    }

    if (hasDays) {
      const days = props.durationDays as number;

      if (!Number.isInteger(days) || !Number.isFinite(days)) {
        return Result.fail(
          DomainError.validation(
            'La duración en días debe ser un número entero',
            { field: 'durationDays' },
          ),
        );
      }

      if (
        days < Membership.MIN_DURATION_DAYS ||
        days > Membership.MAX_DURATION_DAYS
      ) {
        return Result.fail(
          DomainError.validation(
            `La duración en días debe estar entre ${Membership.MIN_DURATION_DAYS} y ${Membership.MAX_DURATION_DAYS}`,
            {
              field: 'durationDays',
              min: Membership.MIN_DURATION_DAYS,
              max: Membership.MAX_DURATION_DAYS,
            },
          ),
        );
      }

      return Result.ok({ durationDays: days, durationMonths: null });
    }

    const months = props.durationMonths as number;

    if (!Number.isInteger(months) || !Number.isFinite(months)) {
      return Result.fail(
        DomainError.validation(
          'La duración en meses debe ser un número entero',
          { field: 'durationMonths' },
        ),
      );
    }

    if (
      months < Membership.MIN_DURATION_MONTHS ||
      months > Membership.MAX_DURATION_MONTHS
    ) {
      return Result.fail(
        DomainError.validation(
          `La duración en meses debe estar entre ${Membership.MIN_DURATION_MONTHS} y ${Membership.MAX_DURATION_MONTHS}`,
          {
            field: 'durationMonths',
            min: Membership.MIN_DURATION_MONTHS,
            max: Membership.MAX_DURATION_MONTHS,
          },
        ),
      );
    }

    return Result.ok({ durationDays: null, durationMonths: months });
  }

  // ==========================================================================
  // Cálculo de vigencia
  // ==========================================================================

  /**
   * `endDate` exclusiva:
   * - 7 días desde 2026-10-13 → 2026-10-20 (activa del 13 al 19).
   * - 1 mes desde 2026-10-13 → 2026-11-13 (activa del 13-oct al 12-nov).
   * - 1 mes desde 2026-01-31 → 2026-03-01 (el día 31 no existe en febrero:
   *   fin exclusivo el 1 del mes siguiente, cubre hasta el 28/29-feb).
   */
  private static calculateEndDate(
    startDate: Date,
    durationDays: number | null,
    durationMonths: number | null,
  ): Date {
    const endDate = new Date(startDate);

    if (durationDays !== null) {
      endDate.setUTCDate(endDate.getUTCDate() + durationDays);
      return Membership.toCalendarDate(endDate);
    }

    const months = durationMonths as number;
    const originalDay = endDate.getUTCDate();

    endDate.setUTCMonth(endDate.getUTCMonth() + months);

    // Si el mes destino no tiene el día de inicio (31 ene + 1 mes), setUTCMonth
    // desborda (como mucho 3 días) al mes siguiente. Como `endDate` es
    // exclusiva, el fin es el día 1 de ese mes siguiente: el cliente conserva
    // hasta el último día del mes destino (28/29-feb) y no pierde días.
    if (endDate.getUTCDate() < originalDay) {
      endDate.setUTCDate(1);
    }

    return Membership.toCalendarDate(endDate);
  }

  // ==========================================================================
  // Construcción
  // ==========================================================================

  static create(props: {
    customerId: string;
    planId: string;
    saleId: string;
    startDate: Date;
    durationDays?: number | null;
    durationMonths?: number | null;
  }): Result<Membership, DomainError> {
    const customerIdResult = Membership.validateUuid(
      props.customerId,
      'customerId',
    );
    if (customerIdResult.isFailure()) {
      return Result.fail(customerIdResult.getError());
    }

    const planIdResult = Membership.validateUuid(props.planId, 'planId');
    if (planIdResult.isFailure()) {
      return Result.fail(planIdResult.getError());
    }

    const saleIdResult = Membership.validateUuid(props.saleId, 'saleId');
    if (saleIdResult.isFailure()) {
      return Result.fail(saleIdResult.getError());
    }

    const startDateResult = Membership.validateDate(
      props.startDate,
      'startDate',
    );
    if (startDateResult.isFailure()) {
      return Result.fail(startDateResult.getError());
    }

    const durationsResult = Membership.normalizeDurations({
      durationDays: props.durationDays,
      durationMonths: props.durationMonths,
    });
    if (durationsResult.isFailure()) {
      return Result.fail(durationsResult.getError());
    }

    const { durationDays, durationMonths } = durationsResult.getValue();
    const startDate = startDateResult.getValue();

    return Result.ok(
      new Membership(
        null,
        customerIdResult.getValue(),
        planIdResult.getValue(),
        saleIdResult.getValue(),
        startDate,
        Membership.calculateEndDate(startDate, durationDays, durationMonths),
        MembershipStatusEnum.ACTIVE,
        null,
        null,
      ),
    );
  }

  /**
   * Frontera de confianza: reconstruye sin revalidar.
   * Normaliza las fechas a calendario UTC por si el driver devuelve hora.
   */
  static fromPersistence(props: {
    id: string;
    customerId: string;
    planId: string;
    saleId: string;
    startDate: Date;
    endDate: Date;
    status: MembershipStatusEnum;
    createdAt: Date;
    updatedAt: Date;
  }): Membership {
    return new Membership(
      props.id,
      props.customerId,
      props.planId,
      props.saleId,
      Membership.toCalendarDate(props.startDate),
      Membership.toCalendarDate(props.endDate),
      props.status,
      props.createdAt,
      props.updatedAt,
    );
  }

  // ==========================================================================
  // Mutaciones (inmutables)
  // ==========================================================================

  /** Cancela una membresía activa. No se puede cancelar una ya expirada. */
  cancel(): Result<Membership, DomainError> {
    if (this._status === MembershipStatusEnum.CANCELLED) {
      return Result.fail(
        DomainError.invalidState('La membresía ya está cancelada', {
          field: 'status',
          status: this._status,
        }),
      );
    }

    if (this._status === MembershipStatusEnum.EXPIRED) {
      return Result.fail(
        DomainError.invalidState(
          'No se puede cancelar una membresía expirada',
          { field: 'status', status: this._status },
        ),
      );
    }

    return Result.ok(
      this.copyWith({
        status: MembershipStatusEnum.CANCELLED,
        updatedAt: new Date(),
      }),
    );
  }

  /** Marca como expirada una membresía activa. */
  expire(): Result<Membership, DomainError> {
    if (this._status === MembershipStatusEnum.EXPIRED) {
      return Result.fail(
        DomainError.invalidState('La membresía ya está expirada', {
          field: 'status',
          status: this._status,
        }),
      );
    }

    if (this._status === MembershipStatusEnum.CANCELLED) {
      return Result.fail(
        DomainError.invalidState(
          'No se puede expirar una membresía cancelada',
          { field: 'status', status: this._status },
        ),
      );
    }

    return Result.ok(
      this.copyWith({
        status: MembershipStatusEnum.EXPIRED,
        updatedAt: new Date(),
      }),
    );
  }

  // ==========================================================================
  // Consultas de vigencia
  // ==========================================================================

  isPersisted(): boolean {
    return this._id !== null;
  }

  /**
   * Activa si el estado es `ACTIVE` y la fecha está en `[startDate, endDate)`.
   * Un `atDate` inválido devuelve `false` (nunca lanza).
   *
   * `atDate` es un día de calendario a las 00:00Z (`bogotaToday()`); si se
   * omite, se usa el día actual de Bogotá, no el día UTC.
   */
  isActive(atDate: Date = bogotaToday()): boolean {
    if (this._status !== MembershipStatusEnum.ACTIVE) {
      return false;
    }

    if (!(atDate instanceof Date) || Number.isNaN(atDate.getTime())) {
      return false;
    }

    const today = Membership.toCalendarDate(atDate);

    return (
      today.getTime() >= this._startDate.getTime() &&
      today.getTime() < this._endDate.getTime()
    );
  }

  /** Días completos restantes hasta `endDate` (exclusiva). Nunca negativo. */
  getRemainingDays(atDate: Date = bogotaToday()): number {
    if (!this.isActive(atDate)) {
      return 0;
    }

    const today = Membership.toCalendarDate(atDate);
    const difference = this._endDate.getTime() - today.getTime();

    return Math.max(0, Math.ceil(difference / MILLISECONDS_PER_DAY));
  }

  isCancelled(): boolean {
    return this._status === MembershipStatusEnum.CANCELLED;
  }

  isExpired(): boolean {
    return this._status === MembershipStatusEnum.EXPIRED;
  }

  equals(other: Membership | null | undefined): boolean {
    if (!other) return false;
    if (this._id === null || other._id === null) return false;
    return this._id === other._id;
  }

  // ==========================================================================
  // Copia inmutable
  // ==========================================================================

  private copyWith(
    props: Partial<{
      id: string;
      customerId: string;
      planId: string;
      saleId: string;
      startDate: Date;
      endDate: Date;
      status: MembershipStatusEnum;
      createdAt: Date;
      updatedAt: Date;
    }>,
  ): Membership {
    return new Membership(
      props.id !== undefined ? props.id : this._id,
      props.customerId !== undefined ? props.customerId : this._customerId,
      props.planId !== undefined ? props.planId : this._planId,
      props.saleId !== undefined ? props.saleId : this._saleId,
      props.startDate !== undefined ? props.startDate : this._startDate,
      props.endDate !== undefined ? props.endDate : this._endDate,
      props.status !== undefined ? props.status : this._status,
      props.createdAt !== undefined ? props.createdAt : this._createdAt,
      props.updatedAt !== undefined ? props.updatedAt : this._updatedAt,
    );
  }

  // ==========================================================================
  // Getters (solo lectura; las fechas se devuelven como copia)
  // ==========================================================================

  get id(): string | null {
    return this._id;
  }

  get customerId(): string {
    return this._customerId;
  }

  get planId(): string {
    return this._planId;
  }

  get saleId(): string {
    return this._saleId;
  }

  get startDate(): Date {
    return new Date(this._startDate);
  }

  get endDate(): Date {
    return new Date(this._endDate);
  }

  get status(): MembershipStatusEnum {
    return this._status;
  }

  get createdAt(): Date | null {
    return this._createdAt ? new Date(this._createdAt) : null;
  }

  get updatedAt(): Date | null {
    return this._updatedAt ? new Date(this._updatedAt) : null;
  }
}
