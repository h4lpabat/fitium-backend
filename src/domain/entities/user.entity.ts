import { Result } from 'src/shared/result';
import { DomainError } from '../errors/domain.error';

export class User {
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

  /** `tokenVersion Int` en el schema (PostgreSQL INTEGER). */
  private static readonly MAX_TOKEN_VERSION = 2_147_483_647;

  private constructor(
    public readonly _id: string | null,
    public readonly _name: string,
    public readonly _email: string,
    public readonly _passwordHash: string,
    public readonly _isActive: boolean,
    public readonly _hashedRefreshToken: string | null,
    public readonly _refreshTokenExpiresAt: Date | null,
    public readonly _tokenVersion: number,
    public readonly _createdAt: Date | null,
    public readonly _updatedAt: Date | null,
  ) {}

  private static normalizeName(value: unknown): Result<string, DomainError> {
    if (typeof value !== 'string') {
      return Result.fail(
        DomainError.validation('El nombre debe ser una cadena de texto'),
      );
    }

    if (User.CONTROL_CHARS.test(value)) {
      return Result.fail(
        DomainError.validation(
          'El nombrecontiene caracteres de control no permitidos',
        ),
      );
    }

    if (User.INVISIBLE_CHARS.test(value)) {
      return Result.fail(
        DomainError.validation(
          'El nombre contiene caracteres invisibles no permitidos',
        ),
      );
    }

    const normalized = value.normalize('NFC').replace(/\s+/g, ' ').trim();

    if (normalized.length === 0) {
      return Result.fail(DomainError.validation('El nombre es obligatorio'));
    }

    if ([...normalized].length < User.MIN_NAME_LENGTH) {
      return Result.fail(
        DomainError.validation(
          `El nombre debe tener al menos ${User.MIN_NAME_LENGTH} caracteres`,
        ),
      );
    }

    if ([...normalized].length > User.MAX_NAME_LENGTH) {
      return Result.fail(
        DomainError.validation(
          `El nombre no puede superar los ${User.MAX_NAME_LENGTH} caracteres`,
        ),
      );
    }

    if (!User.HAS_LETTER.test(normalized)) {
      return Result.fail(
        DomainError.validation(`El nombre debe contener al menos una letra`),
      );
    }

    if (!User.NAME_ALLOWED_PATTERN.test(normalized)) {
      return Result.fail(
        DomainError.validation(
          'EL nombre solo puede contener letras, espacios, guiones y apóstrofes',
        ),
      );
    }

    return Result.ok(normalized);
  }

  private static normalizeEmail(value: unknown): Result<string, DomainError> {
    if (typeof value !== 'string') {
      return Result.fail(
        DomainError.validation('El correo debe ser una cadena de texto'),
      );
    }

    if (User.CONTROL_CHARS.test(value)) {
      return Result.fail(
        DomainError.validation(
          'El correo contiene caracteres de control no permitidos',
        ),
      );
    }

    if (User.INVISIBLE_CHARS.test(value)) {
      return Result.fail(
        DomainError.validation(
          'El correo contiene caracteres invisibles no permitidos',
        ),
      );
    }

    const normalized = value.trim().toLowerCase();

    // Un campo opcional vacío se interpreta como "sin correo", no como error.
    if (normalized.length === 0) {
      return Result.ok(null);
    }

    if (normalized.length > User.MAX_EMAIL_LENGTH) {
      return Result.fail(
        DomainError.validation(
          `El correo no puede superar los ${User.MAX_EMAIL_LENGTH} caracteres`,
        ),
      );
    }

    if (!User.EMAIL_PATTERN.test(normalized)) {
      return Result.fail(
        DomainError.validation('El correo no tiene un formato válido'),
      );
    }

    return Result.ok(normalized);
  }

  private static validatePasswordHash(
    hash: string,
  ): Result<string, DomainError> {
    if (!hash || typeof hash !== 'string' || hash.length < 20) {
      return Result.fail(DomainError.validation('Hash de contraseña inválido'));
    }
    return Result.ok(hash);
  }

  private static validateRefreshTokenHash(
    hash: string,
  ): Result<string, DomainError> {
    if (
      typeof hash !== 'string' ||
      hash.trim().length === 0 ||
      hash.length < 20
    ) {
      return Result.fail(
        DomainError.validation('Hash de token de refresco inválido'),
      );
    }
    return Result.ok(hash);
  }

  private static validateRefreshTokenExpiresAt(
    expiresAt: Date,
  ): Result<Date, DomainError> {
    if (!(expiresAt instanceof Date) || Number.isNaN(expiresAt.getTime())) {
      return Result.fail(
        DomainError.validation(
          'La fecha de expiración del token de refresco es inválida',
        ),
      );
    }

    if (expiresAt.getTime() <= Date.now()) {
      return Result.fail(
        DomainError.validation(
          'La fecha de expiración del token de refresco debe ser futura',
        ),
      );
    }

    return Result.ok(new Date(expiresAt.getTime()));
  }

  /**
   * Valida y normaliza los datos de identidad sin exigir el hash.
   * Permite que el caso de uso devuelva 400 antes de consultar la BD.
   */
  static validateProfile(props: {
    name: string;
    email: string;
  }): Result<{ name: string; email: string }, DomainError> {
    const nameResult = User.normalizeName(props.name);
    if (nameResult.isFailure()) return Result.fail(nameResult.getError());

    const emailResult = User.normalizeEmail(props.email);
    if (emailResult.isFailure()) return Result.fail(emailResult.getError());

    return Result.ok({
      name: nameResult.getValue(),
      email: emailResult.getValue(),
    });
  }

  static create(props: {
    name: string;
    email: string;
    passwordHash: string;
  }): Result<User, DomainError> {
    const profileResult = this.validateProfile(props);
    if (profileResult.isFailure()) {
      return Result.fail(profileResult.getError());
    }

    const passwordHashResult = this.validatePasswordHash(props.passwordHash);
    if (passwordHashResult.isFailure()) {
      return Result.fail(passwordHashResult.getError());
    }

    const profile = profileResult.getValue();

    return Result.ok(
      new User(
        null,
        profile.name,
        profile.email,
        passwordHashResult.getValue(),
        true,
        null,
        null,
        0,
        null,
        null,
      ),
    );
  }

  static fromPersistence(props: {
    id: string;
    name: string;
    email: string;
    passwordHash: string;
    isActive: boolean;
    hashedRefreshToken: string | null;
    refreshTokenExpiresAt: Date | null;
    tokenVersion: number;
    createdAt: Date;
    updatedAt: Date;
  }): User {
    return new User(
      props.id,
      props.name,
      props.email,
      props.passwordHash,
      props.isActive,
      props.hashedRefreshToken,
      props.refreshTokenExpiresAt,
      props.tokenVersion,
      props.createdAt,
      props.updatedAt,
    );
  }

  isPersisted(): boolean {
    return this._id !== null;
  }

  private copyWith(
    props: Partial<{
      id: string;
      name: string;
      email: string;
      passwordHash: string;
      isActive: boolean;
      hashedRefreshToken: string | null;
      refreshTokenExpiresAt: Date | null;
      tokenVersion: number;
      createdAt: Date;
      updatedAt: Date;
    }>,
  ): User {
    return new User(
      props.id !== undefined ? props.id : this._id,
      props.name !== undefined ? props.name : this._name,
      props.email !== undefined ? props.email : this._email,
      props.passwordHash !== undefined
        ? props.passwordHash
        : this._passwordHash,
      props.isActive !== undefined ? props.isActive : this._isActive,
      props.hashedRefreshToken !== undefined
        ? props.hashedRefreshToken
        : this._hashedRefreshToken,
      props.refreshTokenExpiresAt !== undefined
        ? props.refreshTokenExpiresAt
        : this._refreshTokenExpiresAt,
      props.tokenVersion !== undefined
        ? props.tokenVersion
        : this._tokenVersion,
      props.createdAt !== undefined ? props.createdAt : this._createdAt,
      props.updatedAt !== undefined ? props.updatedAt : this._updatedAt,
    );
  }

  changeName(name: string): Result<User, DomainError> {
    const result = User.normalizeName(name);
    if (result.isFailure()) return Result.fail(result.getError());

    return Result.ok(
      this.copyWith({
        name: result.getValue(),
        updatedAt: new Date(),
      }),
    );
  }

  changeEmail(email: string): Result<User, DomainError> {
    const result = User.normalizeEmail(email);
    if (result.isFailure()) return Result.fail(result.getError());

    return Result.ok(
      this.copyWith({
        email: result.getValue(),
        updatedAt: new Date(),
      }),
    );
  }

  changePasswordHash(passwordHash: string): Result<User, DomainError> {
    const result = User.validatePasswordHash(passwordHash);
    if (result.isFailure()) return Result.fail(result.getError());

    return Result.ok(
      this.copyWith({
        passwordHash: result.getValue(),
        updatedAt: new Date(),
      }),
    );
  }

  /**
   * Registra un nuevo refresh token (rotación o sesión nueva). Solo existe una
   * sesión activa por usuario: el login la abre con `revokeTokens()` +
   * `setRefreshToken()` (versión nueva), y la persistencia atómica la hace
   * `UserRepository.startSession`.
   */
  setRefreshToken(
    hashedRefreshToken: string,
    expiresAt: Date,
  ): Result<User, DomainError> {
    const hashResult = User.validateRefreshTokenHash(hashedRefreshToken);
    if (hashResult.isFailure()) return Result.fail(hashResult.getError());

    const expiresAtResult = User.validateRefreshTokenExpiresAt(expiresAt);
    if (expiresAtResult.isFailure()) {
      return Result.fail(expiresAtResult.getError());
    }

    return Result.ok(
      this.copyWith({
        hashedRefreshToken: hashResult.getValue(),
        refreshTokenExpiresAt: expiresAtResult.getValue(),
        updatedAt: new Date(),
      }),
    );
  }

  /** Cierra la sesión sin invalidar la versión de tokens. */
  clearRefreshToken(): Result<User, DomainError> {
    return Result.ok(
      this.copyWith({
        hashedRefreshToken: null,
        refreshTokenExpiresAt: null,
        updatedAt: new Date(),
      }),
    );
  }

  /**
   * Invalida todos los tokens emitidos y cierra la sesión actual.
   * El siguiente login emitirá tokens con la nueva versión.
   */
  revokeTokens(): Result<User, DomainError> {
    if (this._tokenVersion >= User.MAX_TOKEN_VERSION) {
      return Result.fail(
        DomainError.invalidState(
          'No se puede incrementar más la versión de tokens',
        ),
      );
    }

    return Result.ok(
      this.copyWith({
        tokenVersion: this._tokenVersion + 1,
        hashedRefreshToken: null,
        refreshTokenExpiresAt: null,
        updatedAt: new Date(),
      }),
    );
  }

  hasValidRefreshToken(now: Date = new Date()): boolean {
    return (
      this._hashedRefreshToken !== null &&
      this._refreshTokenExpiresAt !== null &&
      this._refreshTokenExpiresAt.getTime() > now.getTime()
    );
  }

  isSessionExpired(now: Date = new Date()): boolean {
    return (
      this._refreshTokenExpiresAt === null ||
      this._refreshTokenExpiresAt.getTime() <= now.getTime()
    );
  }

  deactivate(): Result<User, DomainError> {
    if (!this._isActive) {
      return Result.fail(
        DomainError.alreadyInactive('El usuario ya está desactivado'),
      );
    }

    return Result.ok(
      this.copyWith({
        isActive: false,
        updatedAt: new Date(),
      }),
    );
  }

  activate(): Result<User, DomainError> {
    if (this._isActive) {
      return Result.fail(
        DomainError.alreadyActive('El usuario ya está activado'),
      );
    }

    return Result.ok(
      this.copyWith({
        isActive: true,
        updatedAt: new Date(),
      }),
    );
  }

  get id(): string | null {
    return this._id;
  }

  get name(): string {
    return this._name;
  }

  get email(): string {
    return this._email;
  }

  get passwordHash(): string {
    return this._passwordHash;
  }

  get isActive(): boolean {
    return this._isActive;
  }

  get hashRefreshToken(): string | null {
    return this._hashedRefreshToken;
  }

  get refreshTokenExpiresAt(): Date | null {
    return this._refreshTokenExpiresAt
      ? new Date(this._refreshTokenExpiresAt.getTime())
      : null;
  }

  get tokenVersion(): number {
    return this._tokenVersion;
  }
}
