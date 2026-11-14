import { CashRegisterRepository } from 'src/domain/repositories/cash-register.repository';
import { Result } from 'src/shared/result';
import { CreateCashRegisterOutput } from './dtos/create-cash-register.output';
import { ApplicationError } from 'src/application/errors/application.error';
import { CashRegisterMapper } from 'src/application/mappers/cash-register.mapper';
import { CloseCashRegisterInput } from './dtos/close-cash-register.input';

export class CloseCashRegisterUseCase {
  constructor(
    private readonly _cashRegisterRepository: CashRegisterRepository,
  ) {}

  async execute(
    id: string,
    closedById: string,
    input: CloseCashRegisterInput,
  ): Promise<Result<CreateCashRegisterOutput, ApplicationError>> {
    const findcashRegister = await this._cashRegisterRepository.findById(id);
    if (findcashRegister.isFailure()) {
      return Result.fail(
        new ApplicationError(
          findcashRegister.getError().message,
          'INFRASTRUCTURE',
        ),
      );
    }

    const cashRegister = findcashRegister.getValue();

    if (cashRegister === null) {
      return Result.fail(
        ApplicationError.notFound(
          'Caja no encontrada',
          'CASH_REGISTER_NOT_FOUND',
        ),
      );
    }

    const closedResult = cashRegister.close({
      closedById,
      countedAmount: input.countedAmount,
    });

    if (closedResult.isFailure()) {
      return Result.fail(
        new ApplicationError(closedResult.getError().message, 'CONFLICT'),
      );
    }

    const savedCashRegister = await this._cashRegisterRepository.close(
      closedResult.getValue(),
    );

    if (savedCashRegister.isFailure()) {
      return Result.fail(
        new ApplicationError(savedCashRegister.getError().message, 'CONFLICT'),
      );
    }

    return Result.ok(
      CashRegisterMapper.toResponseDTO(savedCashRegister.getValue()),
    );
  }
}
