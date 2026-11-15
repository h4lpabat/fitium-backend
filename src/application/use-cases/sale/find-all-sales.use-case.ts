import { ApplicationError } from 'src/application/errors/application.error';
import { fromRepositoryError } from 'src/application/errors/error.mapper';
import { SaleErrorCode } from 'src/application/errors/sale-error-codes';
import { SaleMapper } from 'src/application/mappers/sale.mapper';
import { UnitOfWork } from 'src/application/shared/unit-of-work';
import { Result } from 'src/shared/result';
import { FindAllSalesInput } from './dtos/find-all-sales.input';
import { SaleOutput } from './dtos/sale.output';
import { toSaleQueryResult } from './sale-query-result';

/** Cabeceras de ventas que cumplen los filtros, de la más reciente a la más antigua. */
export class FindAllSalesUseCase {
  constructor(private readonly unitOfWork: UnitOfWork) {}

  async execute(
    input: FindAllSalesInput = {},
  ): Promise<Result<SaleOutput[], ApplicationError>> {
    if (
      input.startDate !== undefined &&
      input.endDate !== undefined &&
      input.startDate.getTime() > input.endDate.getTime()
    ) {
      return Result.fail(
        ApplicationError.validation(
          'La fecha inicial no puede ser posterior a la fecha final.',
          SaleErrorCode.INVALID_DATE_RANGE,
        ),
      );
    }

    const transactionResult = await this.unitOfWork.execute(
      async ({ saleRepository }) => {
        const salesResult = await saleRepository.findAll({
          cashRegisterId: input.cashRegisterId,
          customerId: input.customerId,
          status: input.status,
          type: input.paymentType,
          startDate: input.startDate,
          endDate: input.endDate,
        });
        if (salesResult.isFailure()) {
          throw fromRepositoryError(salesResult.getError());
        }

        return salesResult
          .getValue()
          .map((sale) => SaleMapper.toSummaryDTO(sale));
      },
    );

    return toSaleQueryResult(
      transactionResult,
      'No se pudieron obtener las ventas',
    );
  }
}
