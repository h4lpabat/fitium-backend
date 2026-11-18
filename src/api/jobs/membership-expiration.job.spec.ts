import { Logger } from '@nestjs/common';
import { SchedulerType } from '@nestjs/schedule/dist/enums/scheduler-type.enum';
import {
  SCHEDULE_CRON_OPTIONS,
  SCHEDULER_NAME,
  SCHEDULER_TYPE,
} from '@nestjs/schedule/dist/schedule.constants';
import { ApplicationError } from 'src/application/errors/application.error';
import {
  ExpireOverdueMembershipsOutput,
  ExpireOverdueMembershipsUseCase,
} from 'src/application/use-cases/membership/expire-overdue-memberships.use-case';
import { Result } from 'src/shared/result';
import {
  EXPIRE_OVERDUE_MEMBERSHIPS_JOB,
  MembershipExpirationJob,
} from './membership-expiration.job';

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

/** Deja correr las microtareas pendientes (promesas ya resueltas). */
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

function setup(execute: jest.Mock<Promise<ExecuteResult>, []>) {
  const useCase = { execute } as unknown as ExpireOverdueMembershipsUseCase;
  return { job: new MembershipExpirationJob(useCase), execute };
}

const okResult = (expiredCount: number) =>
  jest.fn(async (): Promise<ExecuteResult> =>
    Result.ok({ expiredCount, today: TODAY }),
  );

describe('MembershipExpirationJob', () => {
  let logSpy: jest.SpyInstance;
  let debugSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;

  beforeEach(() => {
    logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation();
    debugSpy = jest.spyOn(Logger.prototype, 'debug').mockImplementation();
    warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation();
  });

  afterEach(() => jest.restoreAllMocks());

  describe('metadatos de @Cron', () => {
    const handler = MembershipExpirationJob.prototype.handleCron;

    it('todos los días a las 00:05 en America/Bogota, con nombre', () => {
      expect(Reflect.getMetadata(SCHEDULER_TYPE, handler)).toBe(
        SchedulerType.CRON,
      );
      expect(Reflect.getMetadata(SCHEDULER_NAME, handler)).toBe(
        'expire-overdue-memberships',
      );
      expect(EXPIRE_OVERDUE_MEMBERSHIPS_JOB).toBe('expire-overdue-memberships');
      expect(Reflect.getMetadata(SCHEDULE_CRON_OPTIONS, handler)).toEqual({
        cronTime: '5 0 * * *',
        name: 'expire-overdue-memberships',
        timeZone: 'America/Bogota',
      });
    });
  });

  describe('run', () => {
    it('ejecuta el caso de uso y registra el conteo (log) cuando expira alguna', async () => {
      const { job, execute } = setup(okResult(4));

      await job.run('cron');

      expect(execute).toHaveBeenCalledTimes(1);
      expect(logSpy).toHaveBeenCalledTimes(1);
      expect(logSpy.mock.calls[0][0]).toContain('4');
      expect(logSpy.mock.calls[0][0]).toContain('2026-11-18');
      expect(errorSpy).not.toHaveBeenCalled();
    });

    it('con 0 vencidas registra en debug, no en log', async () => {
      const { job } = setup(okResult(0));

      await job.run('cron');

      expect(debugSpy).toHaveBeenCalledTimes(1);
      expect(logSpy).not.toHaveBeenCalled();
      expect(errorSpy).not.toHaveBeenCalled();
    });

    it('Result fallido → registra error y no lanza', async () => {
      const failure = ApplicationError.internal('falló', 'X_FAILED');
      const { job } = setup(
        jest.fn(async (): Promise<ExecuteResult> => Result.fail(failure)),
      );

      await expect(job.run('cron')).resolves.toBeUndefined();

      expect(errorSpy).toHaveBeenCalledTimes(1);
      expect(errorSpy.mock.calls[0][0]).toContain('X_FAILED');
    });

    it('excepción del caso de uso → registra error y no lanza', async () => {
      const { job } = setup(
        jest.fn(async (): Promise<ExecuteResult> => {
          throw new Error('explotó');
        }),
      );

      await expect(job.run('cron')).resolves.toBeUndefined();

      expect(errorSpy).toHaveBeenCalledTimes(1);
      expect(errorSpy.mock.calls[0][0]).toContain('explotó');
    });

    it('si ya hay una ejecución en curso, la nueva se salta (warn) sin llamar al caso de uso', async () => {
      const pending = deferred<ExecuteResult>();
      const { job, execute } = setup(jest.fn(() => pending.promise));

      const first = job.run('startup');
      await job.run('cron');

      expect(execute).toHaveBeenCalledTimes(1);
      expect(warnSpy).toHaveBeenCalledTimes(1);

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
      const { job } = setup(execute);

      await job.run('cron');
      await job.run('cron');

      expect(execute).toHaveBeenCalledTimes(2);
      expect(warnSpy).not.toHaveBeenCalled();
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
      const { job, execute } = setup(jest.fn(() => pending.promise));

      const returned = job.onApplicationBootstrap();

      // Síncrono: no devuelve una promesa que Nest esperaría.
      expect(returned).toBeUndefined();
      expect(execute).toHaveBeenCalledTimes(1);

      pending.resolve(Result.ok({ expiredCount: 2, today: TODAY }));
      await flush();
      expect(logSpy).toHaveBeenCalledTimes(1);
    });

    it('un fallo en la ejecución de arranque se registra y no queda como rechazo sin manejar', async () => {
      const pending = deferred<ExecuteResult>();
      const { job } = setup(jest.fn(() => pending.promise));
      const unhandled = jest.fn();
      process.on('unhandledRejection', unhandled);

      try {
        job.onApplicationBootstrap();
        pending.reject(new Error('BD caída al arrancar'));
        await flush();
        await flush();

        expect(errorSpy).toHaveBeenCalledTimes(1);
        expect(errorSpy.mock.calls[0][0]).toContain('BD caída al arrancar');
        expect(unhandled).not.toHaveBeenCalled();
      } finally {
        process.off('unhandledRejection', unhandled);
      }
    });
  });
});
