import { FakeAppLogger } from 'src/application/shared/testing/fake-app-logger';
import { toHttp } from 'src/api/interceptors/to-http.testspec';
import { ApplicationError } from 'src/application/errors/application.error';
import { InventoryErrorCode } from 'src/application/errors/inventory-error-codes';
import { CreateInInventoryMovementUseCase } from 'src/application/use-cases/inventory-movement/create-in-inventory-movement.use-case';
import { DomainError } from 'src/domain/errors/domain.error';
import { RepositoryError } from 'src/domain/errors/repository.error';
import { Prisma } from 'src/generated/prisma/client';
import { PrismaService } from 'src/prisma/prisma.service';
import { Result } from 'src/shared/result';
import { PrismaUnitOfWork } from './unit-of-work';

const USER_ID = '22222222-2222-4222-8222-222222222222';
const PRODUCT_ID = '11111111-1111-4111-8111-111111111111';

function transactionTimeout(): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError(
    'Transaction API error: Transaction already closed',
    { code: 'P2028', clientVersion: 'test' },
  );
}

/**
 * UnitOfWork real con un `$transaction` simulado: ejecuta el trabajo con
 * repositorios falsos o, si se indica, rechaza como lo haría Prisma.
 */
function setup(options: { transactionRejects?: unknown } = {}) {
  const repos = {
    userRepository: {
      findById: jest.fn(async () =>
        Result.ok<unknown, RepositoryError>({ id: USER_ID }),
      ),
    },
    productRepository: {
      findById: jest.fn(async () => Result.ok<unknown, RepositoryError>(null)),
    },
  };
  const tx = {};
  const prisma = {
    $transaction: jest.fn(async (work: (tx: unknown) => Promise<unknown>) => {
      if (options.transactionRejects !== undefined) {
        throw options.transactionRejects;
      }
      return work(tx);
    }),
  } as unknown as PrismaService;

  const bind = <T>(repo: T) => ({ withTransaction: () => repo });
  const unitOfWork = new PrismaUnitOfWork(
    prisma,
    bind(repos.userRepository) as never,
    bind({}) as never,
    bind({}) as never,
    bind(repos.productRepository) as never,
    bind({}) as never,
    bind({}) as never,
    bind({}) as never,
    bind({}) as never,
    bind({}) as never,
    bind({}) as never,
  );

  return { unitOfWork, repos };
}

describe('PrismaUnitOfWork: clasificación de errores (I-10)', () => {
  it('P2028 (timeout de transacción interactiva) → INFRASTRUCTURE / 503', async () => {
    const { unitOfWork } = setup({ transactionRejects: transactionTimeout() });

    const result = await unitOfWork.execute(async () => 'nunca');

    const error = result.getError();
    expect(error).toBeInstanceOf(ApplicationError);
    expect((error as ApplicationError).kind).toBe('INFRASTRUCTURE');
    expect(toHttp(error).status).toBe(503);
  });

  it('P2028 como TransactionManagerError (no KnownRequestError) → 503', async () => {
    // Forma real del runtime de Prisma 7: UserFacingError con `code`.
    class TransactionManagerError extends Error {
      name = 'TransactionManagerError';
      code = 'P2028';
      meta = {};
    }
    const { unitOfWork } = setup({
      transactionRejects: new TransactionManagerError(
        'Transaction API error: Transaction already closed',
      ),
    });

    const result = await unitOfWork.execute(async () => 'nunca');

    const http = toHttp(result.getError());
    expect(http.status).toBe(503);
    expect(http.body.code).toBe('UNAVAILABLE');
  });

  it('P2034 (conflicto de escritura) → 503 reintentable', async () => {
    const { unitOfWork } = setup({
      transactionRejects: new Prisma.PrismaClientKnownRequestError(
        'Write conflict',
        { code: 'P2034', clientVersion: 'test' },
      ),
    });

    const result = await unitOfWork.execute(async () => 'nunca');

    expect(toHttp(result.getError()).status).toBe(503);
  });

  it('P2028 a través de un caso de uso → 503 (no 500 *_FAILED)', async () => {
    const { unitOfWork } = setup({ transactionRejects: transactionTimeout() });
    const useCase = new CreateInInventoryMovementUseCase(
      unitOfWork,
      new FakeAppLogger(),
    );

    const result = await useCase.execute(USER_ID, {
      productId: PRODUCT_ID,
      quantity: 3,
    });

    const http = toHttp(result.getError());
    expect(http.status).toBe(503);
    expect(http.body.code).not.toBe(InventoryErrorCode.MOVEMENT_CREATE_FAILED);
  });

  it('un ApplicationError lanzado dentro del trabajo conserva kind y code', async () => {
    const { unitOfWork } = setup();
    const thrown = ApplicationError.conflict(
      'Stock insuficiente',
      InventoryErrorCode.INSUFFICIENT_STOCK,
    );

    const result = await unitOfWork.execute(async () => {
      throw thrown;
    });

    expect(result.getError()).toBe(thrown);
  });

  it('el caso de uso conserva el 404 lanzado para hacer rollback', async () => {
    const { unitOfWork } = setup();
    const useCase = new CreateInInventoryMovementUseCase(
      unitOfWork,
      new FakeAppLogger(),
    );

    const result = await useCase.execute(USER_ID, {
      productId: PRODUCT_ID,
      quantity: 3,
    });

    const http = toHttp(result.getError());
    expect(http.status).toBe(404);
    expect(http.body.code).toBe('NOT_FOUND');
  });

  it('RepositoryError / DomainError lanzados se traducen con los mappers', async () => {
    const { unitOfWork } = setup();

    const repo = await unitOfWork.execute(async () => {
      throw RepositoryError.duplicate();
    });
    const domain = await unitOfWork.execute(async () => {
      throw DomainError.invalidState('Estado inválido');
    });

    expect(toHttp(repo.getError()).status).toBe(409);
    expect(toHttp(domain.getError()).status).toBe(409);
    expect((domain.getError() as ApplicationError).code).toBe('INVALID_STATE');
  });

  it('un bug no reconocido se devuelve tal cual (el caso de uso decide el 500)', async () => {
    const { unitOfWork } = setup();
    const bug = new TypeError('x is undefined');

    const result = await unitOfWork.execute(async () => {
      throw bug;
    });

    expect(result.getError()).toBe(bug);
  });
});
