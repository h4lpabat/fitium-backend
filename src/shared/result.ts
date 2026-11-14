export class Result<T, E> {
  private constructor(
    private readonly success: boolean,
    private readonly value?: T,
    private readonly error?: E,
  ) {}

  public static ok<T, E = never>(value: T): Result<T, E> {
    return new Result<T, E>(true, value, undefined);
  }

  public static fail<T = never, E = unknown>(error: E): Result<T, E> {
    return new Result<T, E>(false, undefined, error);
  }

  isSuccess(): boolean {
    return this.success;
  }

  isFailure(): boolean {
    return !this.success;
  }

  getValue(): T {
    if (this.isFailure()) {
      throw new Error('No se puede obtener el valor de un resultado fallido');
    }

    return this.value as T;
  }

  getError(): E {
    if (this.success) {
      throw new Error('No se puede obtener el error de un resultado exitoso');
    }

    return this.error as E;
  }
}
