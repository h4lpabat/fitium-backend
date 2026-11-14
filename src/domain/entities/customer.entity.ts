import { Result } from 'src/shared/result';
import { DomainError } from '../errors/domain.error';

/**
 * Entidad de dominio `Customer`.
 *
 * Invariantes:
 * - `firstName` / `lastName`: 3–50 caracteres, normalizados a NFC, sin
 *   espacios repetidos, sin caracteres de control/invisibles y solo con
 *   letras, espacios, guiones y apóstrofes.
 * - `email`: opcional; si existe, se normaliza a minúsculas y se valida
 *   formato. Cadena vacía o solo espacios equivale a `null`.
 * - `phone`: opcional; celular colombiano de 10 dígitos que empieza por 3.
 *   Acepta `+57` / `57` y separadores comunes, y se guarda normalizado.
 * - `isActive`: siempre booleano; todo cliente nace activo.
 *
 * La entidad es inmutable: cada mutación devuelve una nueva instancia.
 */
export class Customer {
  private static readonly MIN_NAME_LENGTH = 3;
  private static readonly MAX_NAME_LENGTH = 50;

  /** `email VarChar(150)` en el schema. */
  private static readonly MAX_EMAIL_LENGTH = 150;

  private static readonly CONTROL_CHARS = /[\u0000-\u001F\u007F]/;
  private static readonly INVISIBLE_CHARS =
    /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/;

  /** Letras Unicode, espacio, guion y apóstrofe. Nada de dígitos ni símbolos. */
  private static readonly NAME_ALLOWED_PATTERN = /^[\p{L} '\-]+$/u;
  private static readonly HAS_LETTER = /\p{L}/u;

  private static readonly EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  /** Celular colombiano: 10 dígitos, inicia en 3. */
  private static readonly MOBILE_PATTERN = /^3\d{9}$/;

  private constructor(
    private readonly _id: string | null,
    private readonly _firstName: string,
    private readonly _lastName: string,
    private readonly _phone: string | null,
    private readonly _email: string | null,
    private readonly _isActive: boolean,
    private readonly _createdAt: Date | null,
    private readonly _updatedAt: Date | null,
  ) {}

  // ==========================================================================
  // Validaciones / normalización
  // ==========================================================================

  /**
   * El chequeo de tipo va antes de cualquier método de string. En la versión
   * anterior `firstName?.trim()` se ejecutaba antes del `typeof`, por lo que
   * un número o `null` lanzaba `TypeError` en vez de devolver un `Result`.
   */
  private static normalizeName(
    value: unknown,
    field: 'firstName' | 'lastName',
    label: string,
  ): Result<string, DomainError> {
    if (typeof value !== 'string') {
      return Result.fail(
        DomainError.validation(`${label} debe ser una cadena de texto`, {
          field,
          receivedType: typeof value,
        }),
      );
    }

    if (Customer.CONTROL_CHARS.test(value)) {
      return Result.fail(
        DomainError.validation(
          `${label} contiene caracteres de control no permitidos`,
          { field },
        ),
      );
    }

    if (Customer.INVISIBLE_CHARS.test(value)) {
      return Result.fail(
        DomainError.validation(
          `${label} contiene caracteres invisibles no permitidos`,
          { field },
        ),
      );
    }

    const normalized = value.normalize('NFC').replace(/\s+/g, ' ').trim();

    if (normalized.length === 0) {
      return Result.fail(
        DomainError.validation(`${label} es obligatorio`, { field }),
      );
    }

    if ([...normalized].length < Customer.MIN_NAME_LENGTH) {
      return Result.fail(
        DomainError.validation(
          `${label} debe tener al menos ${Customer.MIN_NAME_LENGTH} caracteres`,
          { field, min: Customer.MIN_NAME_LENGTH },
        ),
      );
    }

    if ([...normalized].length > Customer.MAX_NAME_LENGTH) {
      return Result.fail(
        DomainError.validation(
          `${label} no puede superar los ${Customer.MAX_NAME_LENGTH} caracteres`,
          { field, max: Customer.MAX_NAME_LENGTH },
        ),
      );
    }

    if (!Customer.HAS_LETTER.test(normalized)) {
      return Result.fail(
        DomainError.validation(`${label} debe contener al menos una letra`, {
          field,
        }),
      );
    }

    if (!Customer.NAME_ALLOWED_PATTERN.test(normalized)) {
      return Result.fail(
        DomainError.validation(
          `${label} solo puede contener letras, espacios, guiones y apóstrofes`,
          { field },
        ),
      );
    }

    return Result.ok(normalized);
  }

  private static normalizeEmail(
    value: unknown,
  ): Result<string | null, DomainError> {
    if (value === null || value === undefined) {
      return Result.ok(null);
    }

    if (typeof value !== 'string') {
      return Result.fail(
        DomainError.validation('El correo debe ser una cadena de texto', {
          field: 'email',
          receivedType: typeof value,
        }),
      );
    }

    if (Customer.CONTROL_CHARS.test(value)) {
      return Result.fail(
        DomainError.validation(
          'El correo contiene caracteres de control no permitidos',
          { field: 'email' },
        ),
      );
    }

    if (Customer.INVISIBLE_CHARS.test(value)) {
      return Result.fail(
        DomainError.validation(
          'El correo contiene caracteres invisibles no permitidos',
          { field: 'email' },
        ),
      );
    }

    const normalized = value.trim().toLowerCase();

    // Un campo opcional vacío se interpreta como "sin correo", no como error.
    if (normalized.length === 0) {
      return Result.ok(null);
    }

    if (normalized.length > Customer.MAX_EMAIL_LENGTH) {
      return Result.fail(
        DomainError.validation(
          `El correo no puede superar los ${Customer.MAX_EMAIL_LENGTH} caracteres`,
          { field: 'email', max: Customer.MAX_EMAIL_LENGTH },
        ),
      );
    }

    if (!Customer.EMAIL_PATTERN.test(normalized)) {
      return Result.fail(
        DomainError.validation('El correo no tiene un formato válido', {
          field: 'email',
        }),
      );
    }

    return Result.ok(normalized);
  }

  /**
   * Normaliza el celular quitando separadores y el prefijo país.
   * Acepta: `3001234567`, `300 123 4567`, `+57 300-123-4567`, `573001234567`.
   * Guarda siempre los 10 dígitos locales.
   */
  private static normalizePhone(
    value: unknown,
  ): Result<string | null, DomainError> {
    if (value === null || value === undefined) {
      return Result.ok(null);
    }

    if (typeof value !== 'string') {
      return Result.fail(
        DomainError.validation(
          'El número de celular debe ser una cadena de texto',
          { field: 'phone', receivedType: typeof value },
        ),
      );
    }

    if (Customer.CONTROL_CHARS.test(value)) {
      return Result.fail(
        DomainError.validation(
          'El número de celular contiene caracteres no permitidos',
          { field: 'phone' },
        ),
      );
    }

    let digits = value.replace(/[\s().-]/g, '');

    if (digits.length === 0) {
      return Result.ok(null);
    }

    if (digits.startsWith('+57')) {
      digits = digits.slice(3);
    } else if (digits.startsWith('57') && digits.length === 12) {
      digits = digits.slice(2);
    }

    if (!Customer.MOBILE_PATTERN.test(digits)) {
      return Result.fail(
        DomainError.validation(
          'El número de celular debe tener 10 dígitos y empezar por 3',
          { field: 'phone' },
        ),
      );
    }

    return Result.ok(digits);
  }

  // ==========================================================================
  // Construcción
  // ==========================================================================

  static create(props: {
    firstName: string;
    lastName: string;
    email?: string | null;
    phone?: string | null;
  }): Result<Customer, DomainError> {
    const firstNameResult = Customer.normalizeName(
      props.firstName,
      'firstName',
      'El nombre',
    );
    if (firstNameResult.isFailure()) {
      return Result.fail(firstNameResult.getError());
    }

    const lastNameResult = Customer.normalizeName(
      props.lastName,
      'lastName',
      'El apellido',
    );
    if (lastNameResult.isFailure()) {
      return Result.fail(lastNameResult.getError());
    }

    const emailResult = Customer.normalizeEmail(props.email);
    if (emailResult.isFailure()) {
      return Result.fail(emailResult.getError());
    }

    const phoneResult = Customer.normalizePhone(props.phone);
    if (phoneResult.isFailure()) {
      return Result.fail(phoneResult.getError());
    }

    return Result.ok(
      new Customer(
        null,
        firstNameResult.getValue(),
        lastNameResult.getValue(),
        phoneResult.getValue(),
        emailResult.getValue(),
        true,
        null,
        null,
      ),
    );
  }

  /** Frontera de confianza: reconstruye sin revalidar. */
  static fromPersistence(props: {
    id: string;
    firstName: string;
    lastName: string;
    phone: string | null;
    email: string | null;
    isActive: boolean;
    createdAt: Date;
    updatedAt: Date;
  }): Customer {
    return new Customer(
      props.id,
      props.firstName,
      props.lastName,
      props.phone,
      props.email,
      props.isActive,
      props.createdAt,
      props.updatedAt,
    );
  }

  // ==========================================================================
  // Mutaciones (inmutables)
  // ==========================================================================

  changeFirstName(firstName: string): Result<Customer, DomainError> {
    const result = Customer.normalizeName(firstName, 'firstName', 'El nombre');
    if (result.isFailure()) return Result.fail(result.getError());

    return Result.ok(
      this.copyWith({ firstName: result.getValue(), updatedAt: new Date() }),
    );
  }

  changeLastName(lastName: string): Result<Customer, DomainError> {
    const result = Customer.normalizeName(lastName, 'lastName', 'El apellido');
    if (result.isFailure()) return Result.fail(result.getError());

    return Result.ok(
      this.copyWith({ lastName: result.getValue(), updatedAt: new Date() }),
    );
  }

  /** `null` limpia el correo; una cadena vacía también. */
  changeEmail(email: string | null): Result<Customer, DomainError> {
    const result = Customer.normalizeEmail(email);
    if (result.isFailure()) return Result.fail(result.getError());

    return Result.ok(
      this.copyWith({ email: result.getValue(), updatedAt: new Date() }),
    );
  }

  /** `null` limpia el teléfono; una cadena vacía también. */
  changePhone(phone: string | null): Result<Customer, DomainError> {
    const result = Customer.normalizePhone(phone);
    if (result.isFailure()) return Result.fail(result.getError());

    return Result.ok(
      this.copyWith({ phone: result.getValue(), updatedAt: new Date() }),
    );
  }

  deactivate(): Result<Customer, DomainError> {
    if (!this._isActive) {
      return Result.fail(
        DomainError.alreadyInactive('El cliente ya está desactivado'),
      );
    }

    return Result.ok(this.copyWith({ isActive: false, updatedAt: new Date() }));
  }

  activate(): Result<Customer, DomainError> {
    if (this._isActive) {
      return Result.fail(
        DomainError.alreadyActive('El cliente ya está activado'),
      );
    }

    return Result.ok(this.copyWith({ isActive: true, updatedAt: new Date() }));
  }

  // ==========================================================================
  // Consultas
  // ==========================================================================

  isPersisted(): boolean {
    return this._id !== null;
  }

  equals(other: Customer | null | undefined): boolean {
    if (!other) return false;
    if (this._id === null || other._id === null) return false;
    return this._id === other._id;
  }

  get fullName(): string {
    return `${this._firstName} ${this._lastName}`;
  }

  // ==========================================================================
  // Copia inmutable
  // ==========================================================================

  /**
   * `!== undefined` en lugar de `??`: permite limpiar `email`/`phone` a `null`
   * y no pierde valores falsy.
   */
  private copyWith(
    props: Partial<{
      id: string;
      firstName: string;
      lastName: string;
      phone: string | null;
      email: string | null;
      isActive: boolean;
      createdAt: Date;
      updatedAt: Date;
    }>,
  ): Customer {
    return new Customer(
      props.id !== undefined ? props.id : this._id,
      props.firstName !== undefined ? props.firstName : this._firstName,
      props.lastName !== undefined ? props.lastName : this._lastName,
      props.phone !== undefined ? props.phone : this._phone,
      props.email !== undefined ? props.email : this._email,
      props.isActive !== undefined ? props.isActive : this._isActive,
      props.createdAt !== undefined ? props.createdAt : this._createdAt,
      props.updatedAt !== undefined ? props.updatedAt : this._updatedAt,
    );
  }

  // ==========================================================================
  // Getters (solo lectura)
  // ==========================================================================

  get id(): string | null {
    return this._id;
  }

  get firstName(): string {
    return this._firstName;
  }

  get lastName(): string {
    return this._lastName;
  }

  get email(): string | null {
    return this._email;
  }

  get phone(): string | null {
    return this._phone;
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
