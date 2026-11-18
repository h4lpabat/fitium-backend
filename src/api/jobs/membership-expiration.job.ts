import { Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { ApplicationError } from 'src/application/errors/application.error';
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
 */
export class MembershipExpirationJob implements OnApplicationBootstrap {
  private readonly logger = new Logger(MembershipExpirationJob.name);
  private inFlight = false;

  constructor(
    private readonly expireOverdueMemberships: ExpireOverdueMembershipsUseCase,
  ) {}

  onApplicationBootstrap(): void {
    // A propósito sin await: Nest esperaría la promesa antes de escuchar.
    // `run` nunca rechaza, así que no queda ningún rechazo sin manejar.
    void this.run('startup');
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
      this.logger.warn(
        `Expiración de membresías (${trigger}) omitida: ya hay una ejecución en curso`,
      );
      return;
    }

    this.inFlight = true;
    try {
      const result = await this.expireOverdueMemberships.execute();

      if (result.isFailure()) {
        const error = result.getError();
        this.logger.error(
          `Expiración de membresías (${trigger}) falló: [${error.code}] ${error.message}`,
          describeCause(error),
        );
        return;
      }

      const { expiredCount, today } = result.getValue();
      const message = `Expiración de membresías (${trigger}): ${expiredCount} marcadas EXPIRED (corte ${toDateOnlyString(today)})`;
      if (expiredCount > 0) {
        this.logger.log(message);
      } else {
        this.logger.debug(message);
      }
    } catch (error) {
      this.logger.error(
        `Expiración de membresías (${trigger}) lanzó una excepción: ${errorMessage(error)}`,
        error instanceof Error ? error.stack : undefined,
      );
    } finally {
      this.inFlight = false;
    }
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Stack de la causa original (p. ej. el RepositoryError), si la hay. */
function describeCause(error: ApplicationError): string | undefined {
  const cause = (error as { cause?: unknown }).cause;
  if (cause instanceof Error) {
    return cause.stack;
  }
  return error.stack;
}
