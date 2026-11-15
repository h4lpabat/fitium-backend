import { PATH_METADATA } from '@nestjs/common/constants';
import { toHttp } from 'src/api/interceptors/to-http.testspec';
import { GetCashRegisterSummaryUseCase } from 'src/application/use-cases/cash-register/get-cash-register-summary.use-case';
import { CashRegister } from 'src/domain/entities/cash-register.entity';
import { RepositoryError } from 'src/domain/errors/repository.error';
import { CashRegisterRepository } from 'src/domain/repositories/cash-register.repository';
import { Result } from 'src/shared/result';
import { CashRegisterController } from './cash-register.controller';

const CASH_ID = '55555555-5555-4555-8555-555555555555';

function controllerWith(repo: Partial<CashRegisterRepository>) {
  const summary = new GetCashRegisterSummaryUseCase(
    repo as CashRegisterRepository,
  );
  const unused = {} as never;
  return new CashRegisterController(
    unused,
    unused,
    unused,
    unused,
    unused,
    summary,
  );
}

async function httpOf(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return toHttp(error);
  }
  throw new Error('se esperaba un error');
}

describe('CashRegisterController: resumen', () => {
  it("'open/summary' se declara antes de ':id/summary' (orden de rutas)", () => {
    const proto = CashRegisterController.prototype as unknown as Record<
      string,
      object
    >;
    const names = Object.getOwnPropertyNames(proto);
    const pathOf = (name: string) =>
      Reflect.getMetadata(PATH_METADATA, proto[name]) as string;

    expect(pathOf('openSummary')).toBe('open/summary');
    expect(pathOf('summary')).toBe(':id/summary');
    expect(names.indexOf('openSummary')).toBeLessThan(
      names.indexOf('summary'),
    );
  });

  it('caja inexistente -> 404 CASH_REGISTER_NOT_FOUND', async () => {
    const controller = controllerWith({
      findById: jest.fn(async () =>
        Result.ok<CashRegister | null, RepositoryError>(null),
      ),
    });

    const http = await httpOf(controller.summary(CASH_ID));

    expect(http.status).toBe(404);
    expect(http.body.code).toBe('CASH_REGISTER_NOT_FOUND');
  });

  it('sin caja abierta -> 404 en open/summary', async () => {
    const controller = controllerWith({
      findOpen: jest.fn(async () =>
        Result.ok<CashRegister | null, RepositoryError>(null),
      ),
    });

    const http = await httpOf(controller.openSummary());

    expect(http.status).toBe(404);
  });
});
