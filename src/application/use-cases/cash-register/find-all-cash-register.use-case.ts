import { ApplicationError } from 'src/application/errors/application.error';
import { CashRegisterRepository } from 'src/domain/repositories/cash-register.repository';
import { Result } from 'src/shared/result';
import { CreateCashRegisterOutput } from './dtos/create-cash-register.output';
import { CashRegisterMapper } from 'src/application/mappers/cash-register.mapper';
import { fromRepositoryError } from 'src/application/errors/error.mapper';

export class FindAllCashRegisterUseCase {
  constructor(
    private readonly _cashRegisterRepository: CashRegisterRepository,
  ) {}

  async execute(): Promise<
    Result<CreateCashRegisterOutput[], ApplicationError>
  > {
    const result = await this._cashRegisterRepository.findAll();

    if (result.isFailure()) {
      return Result.fail(fromRepositoryError(result.getError()));
    }

    const cashes = result.getValue();

    return Result.ok(
      cashes.map((cash) => CashRegisterMapper.toResponseDTO(cash)),
    );
  }
}
