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

/**
 * Abre una caja. Solo puede haber una abierta a la vez (I-02):
 *
 * - `findOpen` es un pre-chequeo para dar un error claro en el caso común.
 * - La garantía real es el índice único parcial `cash_registers_single_open`
 *   (migración 20261113000200): si dos aperturas concurrentes pasan el
 *   pre-chequeo, la segunda falla con P2002 -> DUPLICATE y se responde
 *   409 CASH_REGISTER_ALREADY_OPEN, igual que el pre-chequeo.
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
      return Result.fail(fromRepositoryError(opencashRegister.getError()));
    }

    if (opencashRegister.getValue() !== null) {
      return Result.fail(alreadyOpen());
    }

    const cashRegister = CashRegister.create({
      initialAmount: input.initialAmount,
      openedById,
    });

    if (cashRegister.isFailure()) {
      return Result.fail(fromDomainError(cashRegister.getError()));
    }

    const savedCashRegister = await this._cashRegisterRepository.create(
      cashRegister.getValue(),
    );

    if (savedCashRegister.isFailure()) {
      const error = savedCashRegister.getError();

      return Result.fail(
        error.code === 'DUPLICATE' ? alreadyOpen() : fromRepositoryError(error),
      );
    }

    return Result.ok(
      CashRegisterMapper.toResponseDTO(savedCashRegister.getValue()),
    );
  }
}

function alreadyOpen(): ApplicationError {
  return ApplicationError.conflict(
    'Ya hay una caja abierta: ciérrala antes de abrir una nueva',
    CashRegisterErrorCode.ALREADY_OPEN,
  );
}
