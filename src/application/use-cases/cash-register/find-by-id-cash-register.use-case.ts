import { ApplicationError } from 'src/application/errors/application.error';
import { CashRegisterRepository } from 'src/domain/repositories/cash-register.repository';
import { Result } from 'src/shared/result';
import { CashRegisterMapper } from 'src/application/mappers/cash-register.mapper';
import { fromRepositoryError } from 'src/application/errors/error.mapper';
import { DetailsCashRegisterOutput } from './dtos/details-cash-register.output';

export class FindByIdCashRegisterUseCase {
  constructor(
    private readonly _cashRegisterRepository: CashRegisterRepository,
  ) {}

  async execute(
    cashId: string,
  ): Promise<Result<DetailsCashRegisterOutput, ApplicationError>> {
    const result = await this._cashRegisterRepository.findById(cashId);

    if (result.isFailure()) {
      return Result.fail(fromRepositoryError(result.getError()));
    }

    const cash = result.getValue();

    if (cash === null) {
      return Result.fail(
        ApplicationError.notFound(
          'No se encontró la caja.',
          'CASH_REGISTER_NOT_FOUND',
        ),
      );
    }

    console.log(cash);

    return Result.ok(CashRegisterMapper.toDetailsResponseDTO(cash));
  }
}
