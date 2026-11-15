import { Controller, Get, Param } from '@nestjs/common';
import { ZodValidationPipe } from 'nestjs-zod';
import { FindByIdSaleItemUseCase } from 'src/application/use-cases/sale-item/find-by-id-sale-item.use-case';
import { FindSaleItemsBySaleUseCase } from 'src/application/use-cases/sale-item/find-sale-items-by-sale.use-case';
import { IdParamDto, IdParamSchema } from '../dtos/shared/id';
import { unwrap } from '../shared/unwrap';

/**
 * Detalle de ventas: SOLO LECTURA. Las líneas se crean al registrar la venta
 * (`POST /sales`); un alta/edición suelta se saltaría el descuento de stock y
 * el total calculado en el servidor, por eso no hay POST/PATCH/DELETE aquí.
 */
@Controller('sale-items')
export class SaleItemController {
  constructor(
    private readonly findSaleItemsBySaleUseCase: FindSaleItemsBySaleUseCase,
    private readonly findByIdSaleItemUseCase: FindByIdSaleItemUseCase,
  ) {}

  // Declarada antes de `:id` para que "sale" no se interprete como un id.
  @Get('sale/:saleId')
  async findBySale(
    @Param('saleId', new ZodValidationPipe(IdParamSchema)) saleId: IdParamDto,
  ) {
    return unwrap(await this.findSaleItemsBySaleUseCase.execute(saleId));
  }

  @Get(':id')
  async findById(
    @Param('id', new ZodValidationPipe(IdParamSchema)) id: IdParamDto,
  ) {
    return unwrap(await this.findByIdSaleItemUseCase.execute(id));
  }
}
