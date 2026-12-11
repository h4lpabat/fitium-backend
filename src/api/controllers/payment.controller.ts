import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ZodValidationPipe } from 'nestjs-zod';
import { FindAllPaymentsUseCase } from 'src/application/use-cases/payment/find-all-payments.use-case';
import { FindByIdPaymentUseCase } from 'src/application/use-cases/payment/find-by-id-payment.use-case';
import { FindPaymentsBySaleUseCase } from 'src/application/use-cases/payment/find-payments-by-sale.use-case';
import { RegisterInstallmentPaymentUseCase } from 'src/application/use-cases/payment/register-installment-payment.use-case';
import { CurrentUser } from '../decorators/current-user.decorator';
import {
  CreatePaymentRequestDto,
  CreatePaymentSchema,
} from '../dtos/payment/create-payment.request';
import {
  FindAllPaymentsQueryDto,
  FindAllPaymentsSchema,
} from '../dtos/payment/find-all-payments.request';
import { IdParamDto, IdParamSchema } from '../dtos/shared/id';
import { IdempotencyKeyHeaderDto } from '../dtos/shared/idempotency-key';
import { IdempotencyKey } from '../decorators/idempotency-key.decorator';
import { unwrap } from '../shared/unwrap';

@Controller('payments')
export class PaymentController {
  constructor(
    private readonly registerInstallmentPaymentUseCase: RegisterInstallmentPaymentUseCase,
    private readonly findAllPaymentsUseCase: FindAllPaymentsUseCase,
    private readonly findPaymentsBySaleUseCase: FindPaymentsBySaleUseCase,
    private readonly findByIdPaymentUseCase: FindByIdPaymentUseCase,
  ) {}

  /**
   * Abono a una venta a plazos, en la caja abierta. Idempotente con el
   * encabezado opcional `Idempotency-Key` (UUID).
   */
  @Post()
  async create(
    @CurrentUser('sub') userId: string,
    @IdempotencyKey() idempotencyKey: IdempotencyKeyHeaderDto,
    @Body(new ZodValidationPipe(CreatePaymentSchema))
    request: CreatePaymentRequestDto,
  ) {
    return unwrap(
      await this.registerInstallmentPaymentUseCase.execute(userId, {
        ...request,
        idempotencyKey,
      }),
    );
  }

  @Get()
  async findAll(
    @Query(new ZodValidationPipe(FindAllPaymentsSchema))
    query: FindAllPaymentsQueryDto,
  ) {
    return unwrap(await this.findAllPaymentsUseCase.execute(query));
  }

  @Get('sale/:saleId')
  async findBySale(
    @Param('saleId', new ZodValidationPipe(IdParamSchema)) saleId: IdParamDto,
  ) {
    return unwrap(await this.findPaymentsBySaleUseCase.execute(saleId));
  }

  @Get(':id')
  async findById(
    @Param('id', new ZodValidationPipe(IdParamSchema)) id: IdParamDto,
  ) {
    return unwrap(await this.findByIdPaymentUseCase.execute(id));
  }
}
