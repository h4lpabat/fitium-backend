import { ApplicationError } from 'src/application/errors/application.error';
import { AppLogger } from 'src/application/shared/app-logger';
import { UnitOfWork } from 'src/application/shared/unit-of-work';
import {
  PaymentMethodEnum,
  PaymentTypeEnum,
  SaleStatusEnum,
} from 'src/domain/entities/sale.entity';
import { Result } from 'src/shared/result';
import { CreateCashSaleInput } from './dtos/create-sale.input';
import { CreateSaleOutput } from './dtos/create-sale.output';
import { registerSale } from './register-sale';

/**
 * Venta de contado: el servidor calcula el total con los precios de la BD y
 * registra un único pago por ese total con el medio indicado. Nace `PAID`.
 */
export class CreateCashSaleUseCase {
  constructor(
    private readonly unitOfWork: UnitOfWork,
    private readonly logger: AppLogger,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async execute(
    userId: string,
    input: CreateCashSaleInput,
  ): Promise<Result<CreateSaleOutput, ApplicationError>> {
    const method = input.paymentMethod as PaymentMethodEnum;

    if (!Object.values(PaymentMethodEnum).includes(method)) {
      return Result.fail(
        ApplicationError.validation('El medio de pago no es válido'),
      );
    }

    return registerSale(this.unitOfWork, this.logger, {
      now: this.clock(),
      userId,
      cashRegisterId: input.cashRegisterId,
      customerId: input.customerId ?? null,
      idempotencyKey: input.idempotencyKey ?? null,
      requestedSalePayment: { method, amount: null },
      paymentType: PaymentTypeEnum.CASH,
      items: input.items,
      resolvePayments: (total) => ({
        status: SaleStatusEnum.PAID,
        pendingBalance: 0,
        payments: [{ amount: total, method }],
      }),
    });
  }
}
