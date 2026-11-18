import { ArgumentsHost } from '@nestjs/common';
import { FakeAppLogger } from 'src/application/shared/testing/fake-app-logger';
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

  // El logger falso no escribe nada: los 5xx no ensucian la salida.
  const filter = new AllExceptionsFilter(new FakeAppLogger());
  filter.catch(exception, host);

  return {
    status: response.status.mock.calls[0][0] as number,
    body: response.json.mock.calls[0][0] as { code: string; message: string },
  };
}
