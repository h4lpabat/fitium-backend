import { SchedulerRegistry } from '@nestjs/schedule';
import { ApplicationError } from 'src/application/errors/application.error';
import { FakeAppLogger } from 'src/application/shared/testing/fake-app-logger';
import {
  ExpireOverdueMembershipsOutput,
  ExpireOverdueMembershipsUseCase,
} from 'src/application/use-cases/membership/expire-overdue-memberships.use-case';
import { RepositoryError } from 'src/domain/errors/repository.error';
import { Result } from 'src/shared/result';
import {
  EXPIRE_OVERDUE_MEMBERSHIPS_JOB,
  MembershipExpirationJob,
} from './membership-expiration.job';

// Los metadatos de @Cron (expresión, zona horaria, nombre) se verifican por
// la API pública (SchedulerRegistry) en membership-expiration.module.spec.ts.

type ExecuteResult = Result<ExpireOverdueMembershipsOutput, ApplicationError>;

const TODAY = new Date('2026-11-18T00:00:00.000Z');

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Deja correr las microtareas y el siguiente turno del event loop. */
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

function setup(
  execute: jest.Mock<Promise<ExecuteResult>, []>,
  options: { scheduled?: boolean; registry?: 'missing' } = {},
) {
  const useCase = { execute } as unknown as ExpireOverdueMembershipsUseCase;
  const logger = new FakeAppLogger();
  const doesExist = jest.fn(() => options.scheduled ?? true);
  const registry =
    options.registry === 'missing'
      ? undefined
      : ({ doesExist } as unknown as SchedulerRegistry);
  return {
    job: new MembershipExpirationJob(useCase, logger, registry),
    execute,
    logger,
    doesExist,
  };
}

const okResult = (expiredCount: number) =>
  jest.fn(async (): Promise<ExecuteResult> =>
    Result.ok({ expiredCount, today: TODAY }),
  );

describe('MembershipExpirationJob', () => {
  it('nombre del cron', () => {
    expect(EXPIRE_OVERDUE_MEMBERSHIPS_JOB).toBe('expire-overdue-memberships');
  });

  describe('run', () => {
    it.each([4, 0])(
      'registra membership.expiration.completed (info) SIEMPRE, también con %i vencidas',
      async (expiredCount) => {
        const { job, execute, logger } = setup(okResult(expiredCount));

        await job.run('cron');

        expect(execute).toHaveBeenCalledTimes(1);
        expect(logger.events()).toEqual(['membership.expiration.completed']);
        const [entry] = logger.entries;
        expect(entry.level).toBe('info');
        expect(entry.data).toEqual({
          trigger: 'cron',
          expiredCount,
          cutoffDate: '2026-11-18',
          durationMs: expect.any(Number),
        });
        expect(entry.data?.durationMs).toBeGreaterThanOrEqual(0);
      },
    );

    it('Result fallido → membership.expiration.failed (error) con código y error original; no lanza', async () => {
      const cause = RepositoryError.unavailable('ECONNREFUSED');
      const failure = ApplicationError.internal('falló', 'X_FAILED', cause);
      const { job, logger } = setup(
        jest.fn(async (): Promise<ExecuteResult> => Result.fail(failure)),
      );

      await expect(job.run('startup')).resolves.toBeUndefined();

      expect(logger.entries).toEqual([
        {
          level: 'error',
          event: 'membership.expiration.failed',
          data: {
            trigger: 'startup',
            code: 'X_FAILED',
            durationMs: expect.any(Number),
          },
          error: failure,
        },
      ]);
    });

    it('excepción del caso de uso → membership.expiration.failed (error) con la excepción; no lanza', async () => {
      const boom = new Error('explotó');
      const { job, logger } = setup(
        jest.fn(async (): Promise<ExecuteResult> => {
          throw boom;
        }),
      );

      await expect(job.run('cron')).resolves.toBeUndefined();

      expect(logger.entries).toEqual([
        {
          level: 'error',
          event: 'membership.expiration.failed',
          data: { trigger: 'cron', durationMs: expect.any(Number) },
          error: boom,
        },
      ]);
    });

    it('si ya hay una ejecución en curso, la nueva se salta (warn skipped_overlap) sin llamar al caso de uso', async () => {
      const pending = deferred<ExecuteResult>();
      const { job, execute, logger } = setup(jest.fn(() => pending.promise));

      const first = job.run('startup');
      await job.run('cron');

      expect(execute).toHaveBeenCalledTimes(1);
      expect(logger.entries).toEqual([
        {
          level: 'warn',
          event: 'membership.expiration.skipped_overlap',
          data: { trigger: 'cron' },
          error: undefined,
        },
      ]);

      pending.resolve(Result.ok({ expiredCount: 1, today: TODAY }));
      await first;

      // Al terminar se libera el candado: la siguiente sí corre.
      await job.run('cron');
      expect(execute).toHaveBeenCalledTimes(2);
    });

    it('libera el candado aunque la ejecución anterior haya lanzado', async () => {
      const execute = jest
        .fn<Promise<ExecuteResult>, []>()
        .mockRejectedValueOnce(new Error('una vez'))
        .mockResolvedValueOnce(Result.ok({ expiredCount: 0, today: TODAY }));
      const { job, logger } = setup(execute);

      await job.run('cron');
      await job.run('cron');

      expect(execute).toHaveBeenCalledTimes(2);
      expect(logger.has('membership.expiration.skipped_overlap')).toBe(false);
    });
  });

  describe('handleCron', () => {
    it('delega en run y nunca rechaza', async () => {
      const { job, execute } = setup(
        jest.fn(async (): Promise<ExecuteResult> => {
          throw new Error('x');
        }),
      );

      await expect(job.handleCron()).resolves.toBeUndefined();
      expect(execute).toHaveBeenCalledTimes(1);
    });
  });

  describe('onApplicationBootstrap (puesta al día al arrancar)', () => {
    it('dispara una ejecución sin esperarla (no bloquea el arranque)', async () => {
      const pending = deferred<ExecuteResult>();
      const { job, execute, logger } = setup(jest.fn(() => pending.promise));

      const returned = job.onApplicationBootstrap();

      // Síncrono: no devuelve una promesa que Nest esperaría.
      expect(returned).toBeUndefined();
      expect(execute).toHaveBeenCalledTimes(1);

      pending.resolve(Result.ok({ expiredCount: 2, today: TODAY }));
      await flush();
      expect(logger.find('membership.expiration.completed')?.data).toMatchObject(
        { trigger: 'startup', expiredCount: 2 },
      );
    });

    it('un fallo en la ejecución de arranque se registra y no queda como rechazo sin manejar', async () => {
      const pending = deferred<ExecuteResult>();
      const { job, logger } = setup(jest.fn(() => pending.promise));
      const unhandled = jest.fn();
      process.on('unhandledRejection', unhandled);

      try {
        job.onApplicationBootstrap();
        pending.reject(new Error('BD caída al arrancar'));
        await flush();
        await flush();

        const failed = logger.find('membership.expiration.failed');
        expect(failed?.level).toBe('error');
        expect((failed?.error as Error).message).toBe('BD caída al arrancar');
        expect(unhandled).not.toHaveBeenCalled();
      } finally {
        process.off('unhandledRejection', unhandled);
      }
    });

    describe('M1: comprobación de que el cron quedó programado', () => {
      it('cron registrado → no avisa', async () => {
        const { job, logger, doesExist } = setup(okResult(0), {
          scheduled: true,
        });

        job.onApplicationBootstrap();
        await flush();

        expect(doesExist).toHaveBeenCalledWith(
          'cron',
          EXPIRE_OVERDUE_MEMBERSHIPS_JOB,
        );
        expect(logger.has('membership.expiration.not_scheduled')).toBe(false);
      });

      it('cron NO registrado → error membership.expiration.not_scheduled (y la puesta al día corre igual)', async () => {
        const { job, logger, execute } = setup(okResult(0), {
          scheduled: false,
        });

        job.onApplicationBootstrap();
        await flush();

        expect(logger.find('membership.expiration.not_scheduled')).toEqual({
          level: 'error',
          event: 'membership.expiration.not_scheduled',
          data: { job: EXPIRE_OVERDUE_MEMBERSHIPS_JOB },
          error: undefined,
        });
        expect(execute).toHaveBeenCalledTimes(1);
      });

      it('sin ScheduleModule (no hay SchedulerRegistry) → error not_scheduled', async () => {
        const { job, logger } = setup(okResult(0), { registry: 'missing' });

        job.onApplicationBootstrap();
        await flush();

        expect(logger.find('membership.expiration.not_scheduled')).toMatchObject(
          {
            level: 'error',
            data: {
              job: EXPIRE_OVERDUE_MEMBERSHIPS_JOB,
              reason: 'scheduler_unavailable',
            },
          },
        );
      });

      it('la comprobación se difiere: no se hace antes de que Nest monte los cron (mismo tick del hook)', () => {
        const { job, doesExist } = setup(okResult(0));

        job.onApplicationBootstrap();

        expect(doesExist).not.toHaveBeenCalled();
      });

      it('si la comprobación lanza, no rompe nada', async () => {
        const { job, doesExist, logger } = setup(okResult(0));
        doesExist.mockImplementation(() => {
          throw new Error('registry roto');
        });

        job.onApplicationBootstrap();
        await flush();

        expect(logger.has('membership.expiration.not_scheduled')).toBe(true);
      });
    });
  });
});
