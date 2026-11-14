import { CashRegisterRepository } from 'src/domain/repositories/cash-register.repository';
import { CreateCashRegisterInput } from './dtos/create-cash-register.input';
import { Result } from 'src/shared/result';
import { CreateCashRegisterOutput } from './dtos/create-cash-register.output';
import { ApplicationError } from 'src/application/errors/application.error';
import { CashRegister } from 'src/domain/entities/cash-register.entity';
import { CashRegisterMapper } from 'src/application/mappers/cash-register.mapper';

export class OpenCashRegisterUseCase {
  constructor(
    private readonly _cashRegisterRepository: CashRegisterRepository,
  ) {}

  async execute(
    openedById: string,
    input: CreateCashRegisterInput,
  ): Promise<Result<CreateCashRegisterOutput, ApplicationError>> {
    const opencashRegister = await this._cashRegisterRepository.findOpen();

    if (opencashRegister.isFailure()) {
      return Result.fail(
        new ApplicationError(
          'Error al verificar si existe una caja abierta',
          'CONFLICT',
        ),
      );
    }

    if (opencashRegister.getValue() !== null) {
      return Result.fail(
        new ApplicationError(
          'Debes cerrar la caja antes de abrir una nueva',
          'CONFLICT',
        ),
      );
    }

    const cashRegister = CashRegister.create({
      initialAmount: input.initialAmount,
      openedById,
    });

    if (cashRegister.isFailure()) {
      return Result.fail(
        new ApplicationError(cashRegister.getError().message, 'CONFLICT'),
      );
    }

    const savedCashRegister = await this._cashRegisterRepository.create(
      cashRegister.getValue(),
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
