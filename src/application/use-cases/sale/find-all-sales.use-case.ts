import { ApplicationError } from 'src/application/errors/application.error';
import { fromRepositoryError } from 'src/application/errors/error.mapper';
import { SaleErrorCode } from 'src/application/errors/sale-error-codes';
import { SaleMapper } from 'src/application/mappers/sale.mapper';
import {
  PageOutput,
  resolvePage,
} from 'src/application/shared/page';
import { UnitOfWork } from 'src/application/shared/unit-of-work';
import { Result } from 'src/shared/result';
import { FindAllSalesInput } from './dtos/find-all-sales.input';
import { SaleOutput } from './dtos/sale.output';
import { toSaleQueryResult } from './sale-query-result';

/**
 * Una página de cabeceras de ventas que cumplen los filtros, de la más
 * reciente a la más antigua, con el total (`{ items, page, pageSize, total }`).
 */
export class FindAllSalesUseCase {
  constructor(private readonly unitOfWork: UnitOfWork) {}

  async execute(
    input: FindAllSalesInput = {},
  ): Promise<Result<PageOutput<SaleOutput>, ApplicationError>> {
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

    const { page, pageSize } = resolvePage(input);

    const transactionResult = await this.unitOfWork.execute(
      async ({ saleRepository }) => {
        const salesResult = await saleRepository.findPage(
          {
            cashRegisterId: input.cashRegisterId,
            customerId: input.customerId,
            status: input.status,
            type: input.paymentType,
            saleNumber: input.saleNumber,
            startDate: input.startDate,
            endDate: input.endDate,
          },
          { page, pageSize },
        );
        if (salesResult.isFailure()) {
          throw fromRepositoryError(salesResult.getError());
        }
        const { items, total } = salesResult.getValue();

        return {
          items: items.map((sale) => SaleMapper.toSummaryDTO(sale)),
          page,
          pageSize,
          total,
        };
      },
    );

    return toSaleQueryResult(
      transactionResult,
      'No se pudieron obtener las ventas',
    );
  }
}
