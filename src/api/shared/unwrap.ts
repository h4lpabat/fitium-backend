import { ApplicationError } from 'src/application/errors/application.error';
import { Result } from 'src/shared/result';

/**
 * Convierte un Result fallido en una excepción que el AllExceptionsFilter
 * sabe traducir a HTTP. Mantiene a los controladores sin lógica de status.
 */
export function unwrap<T>(result: Result<T, ApplicationError>): T {
  if (result.isFailure()) {
    throw result.getError();
  }

  return result.getValue();
}
