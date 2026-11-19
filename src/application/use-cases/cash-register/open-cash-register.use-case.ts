import { CashRegisterRepository } from 'src/domain/repositories/cash-register.repository';
import { CreateCashRegisterInput } from './dtos/create-cash-register.input';
import { Result } from 'src/shared/result';
import { CreateCashRegisterOutput } from './dtos/create-cash-register.output';
import { ApplicationError } from 'src/application/errors/application.error';
import {
  fromDomainError,
  fromRepositoryError,
} from 'src/application/errors/error.mapper';
import { CashRegisterErrorCode } from 'src/application/errors/cash-register-error-codes';
import { CashRegister } from 'src/domain/entities/cash-register.entity';
import { AppLogger } from 'src/application/shared/app-logger';
import { CashRegisterMapper } from 'src/application/mappers/cash-register.mapper';
import { logSafely } from 'src/application/shared/log-safely';

/**
 * Abre una caja. Solo puede haber una abierta a la vez (I-02):
 *
 * - `findOpen` es un pre-chequeo para dar un error claro en el caso común.
 * - La garantía real es el índice único parcial `cash_registers_single_open`
 *   (migración 20261113000200): si dos aperturas concurrentes pasan el
 *   pre-chequeo, la segunda falla con P2002 -> DUPLICATE y se responde
 *   409 CASH_REGISTER_ALREADY_OPEN, igual que el pre-chequeo.
 *
 * Logs: `cash_register.opened` (info) tras guardar; `cash_register.open.rejected`
 * (warn) si ya hay una abierta, con su id cuando se conoce (pre-chequeo) o
 * `null` (carrera resuelta por el índice); `cash_register.open.failed` (error)
 * en fallos 5xx.
 */
export class OpenCashRegisterUseCase {
  constructor(
    private readonly _cashRegisterRepository: CashRegisterRepository,
    private readonly logger: AppLogger,
  ) {}

  async execute(
    openedById: string,
    input: CreateCashRegisterInput,
  ): Promise<Result<CreateCashRegisterOutput, ApplicationError>> {
    const opencashRegister = await this._cashRegisterRepository.findOpen();

    if (opencashRegister.isFailure()) {
      return this.failed(fromRepositoryError(opencashRegister.getError()));
    }

    const alreadyOpenRegister = opencashRegister.getValue();

    if (alreadyOpenRegister !== null) {
      return this.rejected(alreadyOpenRegister.id ?? null);
    }

    const cashRegister = CashRegister.create({
      initialAmount: input.initialAmount,
      openedById,
    });

    if (cashRegister.isFailure()) {
      // Entrada inválida (400): ya queda en el log de acceso.
      return Result.fail(fromDomainError(cashRegister.getError()));
    }

    const savedCashRegister = await this._cashRegisterRepository.create(
      cashRegister.getValue(),
    );

    if (savedCashRegister.isFailure()) {
      const error = savedCashRegister.getError();

      // DUPLICATE = otra apertura concurrente ganó (índice único parcial); su
      // id no se conoce aquí sin otra consulta.
      return error.code === 'DUPLICATE'
        ? this.rejected(null)
        : this.failed(fromRepositoryError(error));
    }

    const output = CashRegisterMapper.toResponseDTO(
      savedCashRegister.getValue(),
    );

    logSafely(this.logger, 'info', 'cash_register.opened', () => ({
      cashRegisterId: output.id,
      initialAmount: output.initialAmount,
    }));

    return Result.ok(output);
  }

  /** Conflicto de negocio relevante para auditoría: warn. */
  private rejected(
    openCashRegisterId: string | null,
  ): Result<CreateCashRegisterOutput, ApplicationError> {
    const error = alreadyOpen();

    logSafely(this.logger, 'warn', 'cash_register.open.rejected', () => ({
      code: error.code,
      openCashRegisterId,
    }));

    return Result.fail(error);
  }

  /**
   * Fallo de infraestructura o inesperado (5xx): error con el error original.
   * Otros fallos de repositorio que mapean a 4xx (p. ej. FOREIGN_KEY si el
   * usuario no existe) no se registran: los cubre el log de acceso.
   */
  private failed(
    error: ApplicationError,
  ): Result<CreateCashRegisterOutput, ApplicationError> {
    if (isServerFailure(error)) {
      logSafely(this.logger, 'warn', 'cash_register.open.failed', () => ({
        code: error.code,
      }));
    }

    return Result.fail(error);
  }
}

function isServerFailure(error: ApplicationError): boolean {
  return error.kind === 'INFRASTRUCTURE' || error.kind === 'INTERNAL';
}

function alreadyOpen(): ApplicationError {
  return ApplicationError.conflict(
    'Ya hay una caja abierta: ciérrala antes de abrir una nueva',
    CashRegisterErrorCode.ALREADY_OPEN,
  );
}
