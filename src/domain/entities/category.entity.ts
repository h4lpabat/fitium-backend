import { Result } from 'src/shared/result';
import { DomainError } from '../errors/domain.error';

export class Category {
  private static readonly MIN_NAME_LENGTH = 3;
  private static readonly MAX_NAME_LENGTH = 50;

  private static readonly CONTROL_CHARS = /[\u0000-\u001F\u007F]/;
  private static readonly INVISIBLE_CHARS =
    /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/;

  private static readonly NAME_ALLOWED_PATTERN = /^[\p{L} '\-]+$/u;
  private static readonly HAS_LETTER = /\p{L}/u;

  private constructor(
    private readonly _id: string | null,
    private readonly _name: string,
    private readonly _isActive: boolean | null,
    private readonly _createdAt: Date | null,
    private readonly _updatedAt: Date | null,
  ) {}

  private static normalizeName(name: unknown): Result<string, DomainError> {
    if (typeof name !== 'string') {
      return Result.fail(
        new DomainError('El nombre debe ser una cadena de texto'),
      );
    }

    if (Category.CONTROL_CHARS.test(name)) {
      return Result.fail(
        DomainError.validation(
          'El nombre contiene caracteres de control no permitidos',
        ),
      );
    }

    if (Category.INVISIBLE_CHARS.test(name)) {
      return Result.fail(
        DomainError.validation(
          'El nombre contiene caracteres invisibles no permitidos',
        ),
      );
    }

    const normalized = name.normalize('NFC').replace(/\s+/g, ' ').trim();

    if (normalized.length === 0) {
      return Result.fail(DomainError.validation(`El nombre es obligatorio`));
    }

    if ([...normalized].length < Category.MIN_NAME_LENGTH) {
      return Result.fail(
        DomainError.validation(
          'El nombre debe tener al menos ${Category.MIN_NAME_LENGTH} caracteres',
        ),
      );
    }

    if ([...normalized].length > Category.MAX_NAME_LENGTH) {
      return Result.fail(
        DomainError.validation(
          'El nombre no puede superar los ${Customer.MAX_NAME_LENGTH} caracteres',
        ),
      );
    }

    if (!Category.HAS_LETTER.test(normalized)) {
      return Result.fail(
        DomainError.validation('El nombre debe contener al menos una letra'),
      );
    }

    if (!Category.NAME_ALLOWED_PATTERN.test(normalized)) {
      return Result.fail(
        DomainError.validation(
          'El nombre solo puede contener letras, espacios, guiones y apóstrofes',
        ),
      );
    }

    return Result.ok(normalized);
  }

  static create(props: { name: string }): Result<Category, DomainError> {
    const nameResult = Category.normalizeName(props.name);
    if (nameResult.isFailure()) {
      return Result.fail(nameResult.getError());
    }

    return Result.ok(
      new Category(null, nameResult.getValue(), null, null, null),
    );
  }

  static fromPersistence(props: {
    id: string;
    name: string;
    isActive: boolean;
    createdAt: Date;
    updatedAt: Date;
  }): Category {
    return new Category(
      props.id,
      props.name,
      props.isActive,
      props.createdAt,
      props.updatedAt,
    );
  }

  private copyWith(
    props: Partial<{
      id: string;
      name: string;
      isActive: boolean;
      createdAt: Date;
      updatedAt: Date;
    }>,
  ): Category {
    return new Category(
      props.id !== undefined ? props.id : this._id,
      props.name !== undefined ? props.name : this._name,
      props.isActive !== undefined ? props.isActive : this._isActive,
      props.createdAt !== undefined ? props.createdAt : this._createdAt,
      props.updatedAt !== undefined ? props.updatedAt : this._updatedAt,
    );
  }

  changeName(name: string): Result<Category, DomainError> {
    const result = Category.normalizeName(name);
    if (result.isFailure()) return Result.fail(result.getError());

    return Result.ok(
      this.copyWith({
        name: result.getValue(),
        updatedAt: new Date(),
      }),
    );
  }

  deactivate(): Result<Category, DomainError> {
    if (!this._isActive) {
      return Result.fail(new DomainError('La categoria ya está desactivada'));
    }

    return Result.ok(
      this.copyWith({
        isActive: false,
        updatedAt: new Date(),
      }),
    );
  }

  activate(): Result<Category, DomainError> {
    if (this._isActive) {
      return Result.fail(new DomainError('La categoria ya está activada'));
    }

    return Result.ok(
      this.copyWith({
        isActive: true,
        updatedAt: new Date(),
      }),
    );
  }

  isPersisted(): boolean {
    return this._id !== null;
  }

  get id(): string | null {
    return this._id;
  }

  get name(): string {
    return this._name;
  }

  get isActive(): boolean | null {
    return this._isActive;
  }

  get createdAt(): Date | null {
    return this._createdAt;
  }

  get updatedAt(): Date | null {
    return this._updatedAt;
  }
}
