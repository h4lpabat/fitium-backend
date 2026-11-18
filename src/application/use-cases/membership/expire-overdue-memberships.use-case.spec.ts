import { ApplicationError } from 'src/application/errors/application.error';
import { MembershipErrorCode } from 'src/application/errors/membership-error-codes';
import {
  UnitOfWork,
  UnitOfWorkRepositories,
} from 'src/application/shared/unit-of-work';
import { RepositoryError } from 'src/domain/errors/repository.error';
import { Result } from 'src/shared/result';
import { ExpireOverdueMembershipsUseCase } from './expire-overdue-memberships.use-case';

class FakeUnitOfWork extends UnitOfWork {
  executions = 0;

  constructor(private readonly repos: UnitOfWorkRepositories) {
    super();
  }

  async execute<T>(
    work: (repos: UnitOfWorkRepositories) => Promise<T>,
  ): Promise<Result<T, Error>> {
    this.executions += 1;
    try {
      return Result.ok(await work(this.repos));
    } catch (error) {
      return Result.fail(error as Error);
    }
  }
}

function setup(
  now: Date,
  expireOverdue: jest.Mock = jest.fn(async () =>
    Result.ok<number, RepositoryError>(3),
  ),
) {
  const repos = { membershipRepository: { expireOverdue } };
  const uow = new FakeUnitOfWork(repos as unknown as UnitOfWorkRepositories);
  return {
    uow,
    expireOverdue,
    useCase: new ExpireOverdueMembershipsUseCase(uow, () => now),
  };
}

describe('ExpireOverdueMembershipsUseCase', () => {
  it('expira con el día de Bogotá (sin filtro de cliente) dentro del UnitOfWork y devuelve el conteo', async () => {
    // 2026-11-19T03:00Z = 2026-11-18 22:00 en Bogotá: el día UTC ya es 19.
    const { useCase, expireOverdue, uow } = setup(
      new Date('2026-11-19T03:00:00.000Z'),
    );

    const result = await useCase.execute();

    expect(result.isSuccess()).toBe(true);
    const today = new Date('2026-11-18T00:00:00.000Z');
    expect(result.getValue()).toEqual({ expiredCount: 3, today });
    expect(uow.executions).toBe(1);
    expect(expireOverdue).toHaveBeenCalledTimes(1);
    expect(expireOverdue.mock.calls[0]).toEqual([today]);
  });

  it('a las 00:00 de Bogotá (05:00Z) ya usa el día nuevo', async () => {
    const { useCase, expireOverdue } = setup(
      new Date('2026-11-19T05:00:00.000Z'),
    );

    const result = await useCase.execute();

    const today = new Date('2026-11-19T00:00:00.000Z');
    expect(expireOverdue.mock.calls[0]).toEqual([today]);
    expect(result.getValue()).toEqual({ expiredCount: 3, today });
  });

  it('devuelve 0 cuando no hay vencidas', async () => {
    const { useCase } = setup(
      new Date('2026-11-19T12:00:00.000Z'),
      jest.fn(async () => Result.ok<number, RepositoryError>(0)),
    );

    const result = await useCase.execute();

    expect(result.getValue().expiredCount).toBe(0);
  });

  it('fallo del repositorio → Result fallido con ApplicationError mapeado', async () => {
    const repoError = new RepositoryError('conexión caída', 'UNAVAILABLE');
    const { useCase } = setup(
      new Date('2026-11-19T12:00:00.000Z'),
      jest.fn(async () => Result.fail<number, RepositoryError>(repoError)),
    );

    const result = await useCase.execute();

    expect(result.isFailure()).toBe(true);
    const error = result.getError();
    expect(error).toBeInstanceOf(ApplicationError);
    expect(error.code).toBe('UNAVAILABLE');
    expect(error.kind).toBe('INFRASTRUCTURE');
  });

  it('excepción inesperada dentro del UnitOfWork → Result fallido interno', async () => {
    const { useCase } = setup(
      new Date('2026-11-19T12:00:00.000Z'),
      jest.fn(async () => {
        throw new Error('bug');
      }),
    );

    const result = await useCase.execute();

    expect(result.isFailure()).toBe(true);
    const error = result.getError();
    expect(error).toBeInstanceOf(ApplicationError);
    expect(error.kind).toBe('INTERNAL');
    expect(error.code).toBe(MembershipErrorCode.EXPIRE_FAILED);
  });
});
