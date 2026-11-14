import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import {} from '../dtos/category/create-category.request';
import { ZodValidationPipe } from 'nestjs-zod';
import { unwrap } from '../shared/unwrap';
import { CreateCashSaleUseCase } from 'src/application/use-cases/sale/create-cash-sale.use-case';
import { CreateInstallmentsSaleUseCase } from 'src/application/use-cases/sale/create-installments-sale.use-case';
import {
  CreateSaleSchema,
  CreateSaleRequestDto,
} from '../dtos/sale/create-sale.request';
import { CurrentUser } from '../decorators/current-user.decorator';

@Controller('sales')
export class SaleController {
  constructor(
    private readonly createCashSaleUseCase: CreateCashSaleUseCase,
    private readonly createInstallmentsSaleUseCase: CreateInstallmentsSaleUseCase,
  ) {}

  @Post('cash')
  async cash(
    @CurrentUser('sub') id: string,
    @Body(new ZodValidationPipe(CreateSaleSchema))
    request: CreateSaleRequestDto,
  ) {
    return unwrap(await this.createCashSaleUseCase.execute(id, request));
  }

  @Post('installments')
  async installments(
    @CurrentUser('sub') id: string,
    @Body(new ZodValidationPipe(CreateSaleSchema))
    request: CreateSaleRequestDto,
  ) {
    return unwrap(
      await this.createInstallmentsSaleUseCase.execute(id, request),
    );
  }
}
