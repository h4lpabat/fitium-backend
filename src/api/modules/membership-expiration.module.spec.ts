import { ScheduleModule, SchedulerRegistry } from '@nestjs/schedule';
import { Test } from '@nestjs/testing';
import { join } from 'path';
import {
  compactCodeWithoutComments,
  readModuleMetadata,
} from 'src/app-source.testspec';
import { AppLogger } from 'src/application/shared/app-logger';
import { FakeAppLogger } from 'src/application/shared/testing/fake-app-logger';
import { ExpireOverdueMembershipsUseCase } from 'src/application/use-cases/membership/expire-overdue-memberships.use-case';
import { LoggingModule } from 'src/infrastructure/logging/logging.module';
import { PrismaService } from 'src/prisma/prisma.service';
import { Result } from 'src/shared/result';
import {
  EXPIRE_OVERDUE_MEMBERSHIPS_JOB,
  MembershipExpirationJob,
} from '../jobs/membership-expiration.job';
import { MembershipModule } from './membership.module';

const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

const okExecute = () =>
  jest.fn(async () =>
    Result.ok({
      expiredCount: 0,
      today: new Date('2026-11-18T00:00:00.000Z'),
    }),
  );

/** Cableado (sin BD) del proceso programado de expiración de membresías. */
describe('MembershipModule: expiración programada (DI)', () => {
  let logger: FakeAppLogger;

  beforeEach(() => {
    logger = new FakeAppLogger();
  });

  afterEach(() => jest.restoreAllMocks());

  it('resuelve el caso de uso y el job', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [LoggingModule, ScheduleModule.forRoot(), MembershipModule],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      .overrideProvider(AppLogger)
      .useValue(logger)
      .compile();

    expect(moduleRef.get(ExpireOverdueMembershipsUseCase)).toBeInstanceOf(
      ExpireOverdueMembershipsUseCase,
    );
    expect(moduleRef.get(MembershipExpirationJob)).toBeInstanceOf(
      MembershipExpirationJob,
    );
    await moduleRef.close();
  });

  it('al iniciar: registra el cron 00:05 Bogotá, corre una vez y se detiene al cerrar', async () => {
    const execute = okExecute();
    const moduleRef = await Test.createTestingModule({
      imports: [LoggingModule, ScheduleModule.forRoot(), MembershipModule],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      .overrideProvider(AppLogger)
      .useValue(logger)
      .overrideProvider(ExpireOverdueMembershipsUseCase)
      .useValue({ execute })
      .compile();

    await moduleRef.init();
    await flush();
    const registry = moduleRef.get(SchedulerRegistry);
    const job = registry.getCronJob(EXPIRE_OVERDUE_MEMBERSHIPS_JOB);

    try {
      // Puesta al día de arranque, registrada en el log.
      expect(execute).toHaveBeenCalledTimes(1);
      expect(
        logger.find('membership.expiration.completed')?.data,
      ).toMatchObject({ trigger: 'startup', expiredCount: 0 });
      // Con ScheduleModule el cron está programado: no hay aviso.
      expect(logger.has('membership.expiration.not_scheduled')).toBe(false);

      expect(job.running).toBe(true);
      expect(job.cronTime.source).toBe('5 0 * * *');
      expect(job.cronTime.timeZone).toBe('America/Bogota');
      // 07:00 de Bogotá del 18 → próxima ejecución 00:05 del 19 en Bogotá
      // (05:05Z), sea cual sea la zona horaria del servidor.
      expect(
        job.cronTime
          .getNextDateFrom(new Date('2026-11-18T12:00:00.000Z'))
          .toUTC()
          .toISO(),
      ).toBe('2026-11-19T05:05:00.000Z');
      // 23:59 de Bogotá (04:59Z del 19) → 00:05 de Bogotá (05:05Z del 19).
      expect(
        job.cronTime
          .getNextDateFrom(new Date('2026-11-19T04:59:00.000Z'))
          .toUTC()
          .toISO(),
      ).toBe('2026-11-19T05:05:00.000Z');
    } finally {
      await moduleRef.close();
    }

    // Al cerrar la app el cron se detiene y sale del registro (sin timers
    // colgados que mantengan vivo el proceso de Jest).
    expect(job.running).toBe(false);
    expect(registry.doesExist('cron', EXPIRE_OVERDUE_MEMBERSHIPS_JOB)).toBe(
      false,
    );
  });

  it('M1: sin ScheduleModule.forRoot() la app arranca pero registra membership.expiration.not_scheduled', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [LoggingModule, MembershipModule],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      .overrideProvider(AppLogger)
      .useValue(logger)
      .overrideProvider(ExpireOverdueMembershipsUseCase)
      .useValue({ execute: okExecute() })
      .compile();

    await moduleRef.init();
    await flush();
    try {
      expect(logger.find('membership.expiration.not_scheduled')).toMatchObject({
        level: 'error',
        data: { job: EXPIRE_OVERDUE_MEMBERSHIPS_JOB },
      });
    } finally {
      await moduleRef.close();
    }
  });

  // AppModule no se puede importar en Jest (@nestjs/config se publica como
  // ESM), así que se comprueba el registro en el código fuente, analizado con
  // el compilador de TypeScript: un `// ScheduleModule.forRoot(),` comentado
  // no cuenta (ver app.wiring.spec.ts).
  it('AppModule registra ScheduleModule.forRoot() (no comentado)', () => {
    const appModule = join(__dirname, '../../app.module.ts');

    expect(compactCodeWithoutComments(appModule)).toContain(
      "import{ScheduleModule}from'@nestjs/schedule';",
    );
    expect(readModuleMetadata(appModule).imports).toContain(
      'ScheduleModule.forRoot()',
    );
  });
});
