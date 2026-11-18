import { Logger } from '@nestjs/common';
import { ScheduleModule, SchedulerRegistry } from '@nestjs/schedule';
import { Test } from '@nestjs/testing';
import { readFileSync } from 'fs';
import { join } from 'path';
import { ExpireOverdueMembershipsUseCase } from 'src/application/use-cases/membership/expire-overdue-memberships.use-case';
import { PrismaService } from 'src/prisma/prisma.service';
import { Result } from 'src/shared/result';
import {
  EXPIRE_OVERDUE_MEMBERSHIPS_JOB,
  MembershipExpirationJob,
} from '../jobs/membership-expiration.job';
import { MembershipModule } from './membership.module';

/** Cableado (sin BD) del proceso programado de expiración de membresías. */
describe('MembershipModule: expiración programada (DI)', () => {
  afterEach(() => jest.restoreAllMocks());

  it('resuelve el caso de uso y el job', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [ScheduleModule.forRoot(), MembershipModule],
    })
      .overrideProvider(PrismaService)
      .useValue({})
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
    jest.spyOn(Logger.prototype, 'debug').mockImplementation();
    const execute = jest.fn(async () =>
      Result.ok({
        expiredCount: 0,
        today: new Date('2026-11-18T00:00:00.000Z'),
      }),
    );
    const moduleRef = await Test.createTestingModule({
      imports: [ScheduleModule.forRoot(), MembershipModule],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      .overrideProvider(ExpireOverdueMembershipsUseCase)
      .useValue({ execute })
      .compile();

    await moduleRef.init();
    const registry = moduleRef.get(SchedulerRegistry);
    const job = registry.getCronJob(EXPIRE_OVERDUE_MEMBERSHIPS_JOB);

    try {
      // Puesta al día de arranque.
      expect(execute).toHaveBeenCalledTimes(1);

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

  // AppModule no se puede importar en Jest (@nestjs/config se publica como
  // ESM), así que se comprueba el registro en el código fuente.
  it('AppModule registra ScheduleModule.forRoot()', () => {
    const source = readFileSync(join(__dirname, '../../app.module.ts'), 'utf8');
    expect(source).toContain(
      "import { ScheduleModule } from '@nestjs/schedule';",
    );
    expect(source).toMatch(/imports:\s*\[[^\]]*\bScheduleModule\.forRoot\(\),/);
  });
});
