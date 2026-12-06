import { ApplicationError } from 'src/application/errors/application.error';
import { fromRepositoryError } from 'src/application/errors/error.mapper';
import { MembershipErrorCode } from 'src/application/errors/membership-error-codes';
import { UnitOfWork } from 'src/application/shared/unit-of-work';
import { bogotaToday } from 'src/shared/bogota-date';
import { Result } from 'src/shared/result';

export interface ExpireOverdueMembershipsOutput {
  /** Membresías pasadas de ACTIVE a EXPIRED en esta ejecución. */
  expiredCount: number;
  /** Día de corte usado (día de calendario de Bogotá, 00:00Z). */
  today: Date;
}

/**
 * Marca EXPIRED todas las membresías ACTIVE vencidas (`end_date <= hoy` en
 * Bogotá), sin filtro de cliente. La usa el proceso programado diario para
 * que el estado en BD no dependa de que alguien liste membresías.
 *
 * Es idempotente y segura con varias instancias a la vez: el UPDATE usa
 * `FOR UPDATE SKIP LOCKED`, así que una ejecución concurrente salta las filas
 * bloqueadas en lugar de esperarlas (las expirará la otra o la siguiente).
 */
export class ExpireOverdueMembershipsUseCase {
  constructor(
    private readonly unitOfWork: UnitOfWork,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async execute(): Promise<
    Result<ExpireOverdueMembershipsOutput, ApplicationError>
  > {
    const today = bogotaToday(this.clock());

    const transactionResult = await this.unitOfWork.execute(
      async ({ membershipRepository }) => {
        const expireResult = await membershipRepository.expireOverdue(today);
        if (expireResult.isFailure()) {
          throw fromRepositoryError(expireResult.getError());
        }
        return expireResult.getValue();
      },
    );

    if (transactionResult.isFailure()) {
      const error = transactionResult.getError();
      return Result.fail(
        error instanceof ApplicationError
          ? error
          : ApplicationError.internal(
              'No se pudieron expirar las membresías vencidas',
              MembershipErrorCode.EXPIRE_FAILED,
              error,
            ),
      );
    }

    return Result.ok({ expiredCount: transactionResult.getValue(), today });
  }
}
