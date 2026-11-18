import { OnApplicationBootstrap } from '@nestjs/common';
import { Cron, SchedulerRegistry } from '@nestjs/schedule';
import { AppLogger } from 'src/application/shared/app-logger';
import { ExpireOverdueMembershipsUseCase } from 'src/application/use-cases/membership/expire-overdue-memberships.use-case';
import { toDateOnlyString } from 'src/shared/bogota-date';

export const EXPIRE_OVERDUE_MEMBERSHIPS_JOB = 'expire-overdue-memberships';

export type MembershipExpirationTrigger = 'cron' | 'startup';

/**
 * Adaptador de entrada programado (como un controlador, pero disparado por
 * reloj): expira cada día las membresías vencidas para que el estado en BD no
 * dependa de que alguien liste membresías.
 *
 * - Cron diario 00:05 en America/Bogota (independiente de la zona del
 *   servidor; Colombia no tiene horario de verano).
 * - Una ejecución al arrancar, sin bloquear el arranque, para ponerse al día
 *   si el servidor estaba apagado a medianoche.
 * - Nunca lanza: los fallos se registran y se descartan.
 * - Sin solapes en el mismo proceso. Entre procesos/instancias no hay candado:
 *   el UPDATE con `FOR UPDATE SKIP LOCKED` es idempotente y no se bloquea.
 *
 * Eventos de log:
 * - `membership.expiration.completed` (info, siempre; también con 0 vencidas)
 * - `membership.expiration.failed` (error)
 * - `membership.expiration.skipped_overlap` (warn)
 * - `membership.expiration.not_scheduled` (error): el cron no quedó
 *   registrado (p. ej. falta `ScheduleModule.forRoot()`); solo correría la
 *   puesta al día de arranque.
 */
export class MembershipExpirationJob implements OnApplicationBootstrap {
  private inFlight = false;

  constructor(
    private readonly expireOverdueMemberships: ExpireOverdueMembershipsUseCase,
    private readonly logger: AppLogger,
    /** Opcional: sin ScheduleModule no existe, y eso es lo que se avisa. */
    private readonly schedulerRegistry?: SchedulerRegistry,
  ) {}

  onApplicationBootstrap(): void {
    // A propósito sin await: Nest esperaría la promesa antes de escuchar.
    // `run` nunca rechaza, así que no queda ningún rechazo sin manejar.
    void this.run('startup');

    // ScheduleModule monta los cron en SU onApplicationBootstrap, que puede
    // ejecutarse después de este hook: se comprueba en el siguiente turno del
    // event loop para no dar un falso aviso.
    setImmediate(() => this.warnIfNotScheduled());
  }

  @Cron('5 0 * * *', {
    name: EXPIRE_OVERDUE_MEMBERSHIPS_JOB,
    timeZone: 'America/Bogota',
  })
  async handleCron(): Promise<void> {
    await this.run('cron');
  }

  async run(trigger: MembershipExpirationTrigger): Promise<void> {
    if (this.inFlight) {
      this.logger.warn('membership.expiration.skipped_overlap', { trigger });
      return;
    }

    this.inFlight = true;
    const startedAt = performance.now();
    const elapsed = () =>
      Math.round((performance.now() - startedAt) * 100) / 100;
    try {
      const result = await this.expireOverdueMemberships.execute();

      if (result.isFailure()) {
        const error = result.getError();
        this.logger.error(
          'membership.expiration.failed',
          { trigger, code: error.code, durationMs: elapsed() },
          error,
        );
        return;
      }

      const { expiredCount, today } = result.getValue();
      this.logger.info('membership.expiration.completed', {
        trigger,
        expiredCount,
        cutoffDate: toDateOnlyString(today),
        durationMs: elapsed(),
      });
    } catch (error) {
      this.logger.error(
        'membership.expiration.failed',
        { trigger, durationMs: elapsed() },
        error,
      );
    } finally {
      this.inFlight = false;
    }
  }

  private warnIfNotScheduled(): void {
    const job = EXPIRE_OVERDUE_MEMBERSHIPS_JOB;

    if (!this.schedulerRegistry) {
      this.logger.error('membership.expiration.not_scheduled', {
        job,
        reason: 'scheduler_unavailable',
      });
      return;
    }

    try {
      if (!this.schedulerRegistry.doesExist('cron', job)) {
        this.logger.error('membership.expiration.not_scheduled', { job });
      }
    } catch (error) {
      this.logger.error(
        'membership.expiration.not_scheduled',
        { job, reason: 'registry_check_failed' },
        error,
      );
    }
  }
}
