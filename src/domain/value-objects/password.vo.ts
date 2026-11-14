import { Result } from 'src/shared/result';
import { DomainError } from '../errors/domain.error';

export class Password {
  private readonly value: string;
  private readonly isHashed: boolean;

  private constructor(value: string, isHashed: boolean = false) {
    this.value = value;
    this.isHashed = isHashed;
  }

  public static create(plainPassword: string): Result<Password, DomainError> {
    const error = Password.validate(plainPassword);

    if (error) return Result.fail(DomainError.validation(error));

    return Result.ok(new Password(plainPassword, false));
  }

  public static fromHashed(hashedPassword: string): Password {
    return new Password(hashedPassword, true);
  }

  private static validate(password: string): string | null {
    if (!password || password.trim().length === 0) {
      return 'La contraseña no puede estar vacía.';
    }

    if (password.length < 8) {
      return 'La contraseña debe tener al menos 8 caracteres.';
    }

    const hasUpperCase = /[A-Z]/.test(password);
    if (!hasUpperCase) {
      return 'La contraseña debe incluir al menos una letra mayúscula.';
    }

    const hasNumber = /\d/.test(password);
    if (!hasNumber) {
      return 'La contraseña debe incluir al menos un número.';
    }

    const hasSpecialChar = /[!@#$%^&*(),.?":{}|<>\-_=+\[\]\\\/`~;']/.test(
      password,
    );
    if (!hasSpecialChar) {
      return 'La contraseña debe incluir al menos un carácter especial (ej. @, #, $, etc.).';
    }

    return null;
  }

  public getValue(): string {
    return this.value;
  }
}
