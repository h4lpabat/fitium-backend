import { ArgumentsHost } from '@nestjs/common';
import { AllExceptionsFilter } from './http-exception.filter';

// Utilidad de tests (excluida del build por el patrón **/*spec.ts).

/** Ejecuta el filtro global y devuelve el status y el cuerpo enviados. */
export function toHttp(exception: unknown): {
  status: number;
  body: { code: string; message: string };
} {
  const response = {
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
  };
  const host = {
    switchToHttp: () => ({
      getResponse: () => response,
      getRequest: () => ({ url: '/test' }),
    }),
  } as unknown as ArgumentsHost;

  const filter = new AllExceptionsFilter();
  // El filtro loguea los 5xx; se silencia para no ensuciar la salida.
  jest
    .spyOn(
      (filter as unknown as { logger: { error: () => void } }).logger,
      'error',
    )
    .mockImplementation(() => undefined);
  filter.catch(exception, host);

  return {
    status: response.status.mock.calls[0][0] as number,
    body: response.json.mock.calls[0][0] as { code: string; message: string },
  };
}
