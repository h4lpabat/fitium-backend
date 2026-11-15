import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ZodValidationPipe } from 'nestjs-zod';
import { unwrap } from '../shared/unwrap';
import { CreateCashSaleUseCase } from 'src/application/use-cases/sale/create-cash-sale.use-case';
import { CreateInstallmentsSaleUseCase } from 'src/application/use-cases/sale/create-installments-sale.use-case';
import { FindAllSalesUseCase } from 'src/application/use-cases/sale/find-all-sales.use-case';
import { FindByIdSaleUseCase } from 'src/application/use-cases/sale/find-by-id-sale.use-case';
import {
  CreateCashSaleRequestDto,
  CreateCashSaleSchema,
  CreateInstallmentsSaleRequestDto,
  CreateInstallmentsSaleSchema,
} from '../dtos/sale/create-sale.request';
import {
  FindAllSalesQueryDto,
  FindAllSalesSchema,
} from '../dtos/sale/find-all-sales.request';
import { IdParamDto, IdParamSchema } from '../dtos/shared/id';
import { CurrentUser } from '../decorators/current-user.decorator';

@Controller('sales')
export class SaleController {
  constructor(
    private readonly createCashSaleUseCase: CreateCashSaleUseCase,
    private readonly createInstallmentsSaleUseCase: CreateInstallmentsSaleUseCase,
    private readonly findAllSalesUseCase: FindAllSalesUseCase,
    private readonly findByIdSaleUseCase: FindByIdSaleUseCase,
  ) {}

  @Post('cash')
  async cash(
    @CurrentUser('sub') id: string,
    @Body(new ZodValidationPipe(CreateCashSaleSchema))
    request: CreateCashSaleRequestDto,
  ) {
    return unwrap(await this.createCashSaleUseCase.execute(id, request));
  }

  @Post('installments')
  async installments(
    @CurrentUser('sub') id: string,
    @Body(new ZodValidationPipe(CreateInstallmentsSaleSchema))
    request: CreateInstallmentsSaleRequestDto,
  ) {
    return unwrap(
      await this.createInstallmentsSaleUseCase.execute(id, request),
    );
  }

  @Get()
  async findAll(
    @Query(new ZodValidationPipe(FindAllSalesSchema))
    query: FindAllSalesQueryDto,
  ) {
    return unwrap(await this.findAllSalesUseCase.execute(query));
  }

  /** Venta completa: cabecera + líneas + pagos + membresías. */
  @Get(':id')
  async findById(
    @Param('id', new ZodValidationPipe(IdParamSchema)) id: IdParamDto,
  ) {
    return unwrap(await this.findByIdSaleUseCase.execute(id));
  }
}
