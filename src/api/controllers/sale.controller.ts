import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ZodValidationPipe } from 'nestjs-zod';
import { unwrap } from '../shared/unwrap';
import { CancelSaleUseCase } from 'src/application/use-cases/sale/cancel-sale.use-case';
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
  CancelSaleRequestDto,
  CancelSaleSchema,
} from '../dtos/sale/cancel-sale.request';
import {
  FindAllSalesQueryDto,
  FindAllSalesSchema,
} from '../dtos/sale/find-all-sales.request';
import { IdParamDto, IdParamSchema } from '../dtos/shared/id';
import { IdempotencyKeyHeaderDto } from '../dtos/shared/idempotency-key';
import { IdempotencyKey } from '../decorators/idempotency-key.decorator';
import { CurrentUser } from '../decorators/current-user.decorator';

@Controller('sales')
export class SaleController {
  constructor(
    private readonly createCashSaleUseCase: CreateCashSaleUseCase,
    private readonly createInstallmentsSaleUseCase: CreateInstallmentsSaleUseCase,
    private readonly findAllSalesUseCase: FindAllSalesUseCase,
    private readonly findByIdSaleUseCase: FindByIdSaleUseCase,
    private readonly cancelSaleUseCase: CancelSaleUseCase,
  ) {}

  /** Idempotente con el encabezado opcional `Idempotency-Key` (UUID). */
  @Post('cash')
  async cash(
    @CurrentUser('sub') id: string,
    @IdempotencyKey() idempotencyKey: IdempotencyKeyHeaderDto,
    @Body(new ZodValidationPipe(CreateCashSaleSchema))
    request: CreateCashSaleRequestDto,
  ) {
    return unwrap(
      await this.createCashSaleUseCase.execute(id, {
        ...request,
        idempotencyKey,
      }),
    );
  }

  /** Idempotente con el encabezado opcional `Idempotency-Key` (UUID). */
  @Post('installments')
  async installments(
    @CurrentUser('sub') id: string,
    @IdempotencyKey() idempotencyKey: IdempotencyKeyHeaderDto,
    @Body(new ZodValidationPipe(CreateInstallmentsSaleSchema))
    request: CreateInstallmentsSaleRequestDto,
  ) {
    return unwrap(
      await this.createInstallmentsSaleUseCase.execute(id, {
        ...request,
        idempotencyKey,
      }),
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

  /**
   * Anula la venta (solo con su caja aún abierta): devuelve stock, cancela
   * membresías vigentes y responde la venta completa (forma de GET :id).
   * Quién anula sale del JWT.
   */
  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  async cancel(
    @CurrentUser('sub') userId: string,
    @Param('id', new ZodValidationPipe(IdParamSchema)) id: IdParamDto,
    @Body(new ZodValidationPipe(CancelSaleSchema))
    request: CancelSaleRequestDto,
  ) {
    return unwrap(await this.cancelSaleUseCase.execute(userId, id, request));
  }
}
