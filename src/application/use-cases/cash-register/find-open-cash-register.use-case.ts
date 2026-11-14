import { ApplicationError } from 'src/application/errors/application.error';
import { CashRegisterRepository } from 'src/domain/repositories/cash-register.repository';
import { Result } from 'src/shared/result';
import { CreateCashRegisterOutput } from './dtos/create-cash-register.output';
import { CashRegisterMapper } from 'src/application/mappers/cash-register.mapper';
import { fromRepositoryError } from 'src/application/errors/error.mapper';

export class FindOpenCashRegisterUseCase {
  constructor(
    private readonly _cashRegisterRepository: CashRegisterRepository,
  ) {}

  async execute(): Promise<
    Result<CreateCashRegisterOutput | null, ApplicationError>
  > {
    const result = await this._cashRegisterRepository.findOpen();

    if (result.isFailure()) {
      return Result.fail(fromRepositoryError(result.getError()));
    }

    const cash = result.getValue();

    if (cash === null) {
      return Result.ok(null);
    }

    return Result.ok(CashRegisterMapper.toResponseDTO(cash));
  }
}
