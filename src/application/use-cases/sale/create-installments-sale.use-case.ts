import { ApplicationError } from 'src/application/errors/application.error';
import { SaleErrorCode } from 'src/application/errors/sale-error-codes';
import { AppLogger } from 'src/application/shared/app-logger';
import { UnitOfWork } from 'src/application/shared/unit-of-work';
import {
  PaymentMethodEnum,
  PaymentTypeEnum,
  SaleStatusEnum,
} from 'src/domain/entities/sale.entity';
import { Result } from 'src/shared/result';
import { CreateInstallmentsSaleInput } from './dtos/create-sale.input';
import { CreateSaleOutput } from './dtos/create-sale.output';
import { registerSale } from './register-sale';

/**
 * Venta a plazos: cliente obligatorio; el abono inicial es opcional y, si se
 * envía, debe ser MENOR que el total calculado por el servidor (si cubre todo,
 * es una venta de contado). `pendingBalance = total - abono`, estado PENDING.
 */
export class CreateInstallmentsSaleUseCase {
  constructor(
    private readonly unitOfWork: UnitOfWork,
    private readonly logger: AppLogger,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async execute(
    userId: string,
    input: CreateInstallmentsSaleInput,
  ): Promise<Result<CreateSaleOutput, ApplicationError>> {
    if (
      typeof input.customerId !== 'string' ||
      input.customerId.trim().length === 0
    ) {
      return Result.fail(
        ApplicationError.validation(
          'Una venta a plazos requiere un cliente (customerId)',
        ),
      );
    }

    const initialPayment = input.initialPayment;
    const method = initialPayment?.method as PaymentMethodEnum | undefined;

    if (initialPayment !== undefined) {
      if (!Object.values(PaymentMethodEnum).includes(method)) {
        return Result.fail(
          ApplicationError.validation('El medio de pago no es válido'),
        );
      }
      if (
        !Number.isInteger(initialPayment.amount) ||
        initialPayment.amount <= 0
      ) {
        return Result.fail(
          ApplicationError.validation(
            'El abono inicial debe ser un entero mayor que cero',
          ),
        );
      }
    }

    return registerSale(this.unitOfWork, this.logger, {
      now: this.clock(),
      userId,
      cashRegisterId: input.cashRegisterId,
      customerId: input.customerId,
      idempotencyKey: input.idempotencyKey ?? null,
      requestedSalePayment:
        initialPayment === undefined
          ? null
          : {
              method: method as PaymentMethodEnum,
              amount: initialPayment.amount,
            },
      paymentType: PaymentTypeEnum.INSTALLMENTS,
      items: input.items,
      resolvePayments: (total) => {
        const paid = initialPayment?.amount ?? 0;

        if (paid >= total) {
          // Lanza dentro de la transacción (aún sin escrituras) -> rollback.
          throw ApplicationError.validation(
            'El abono inicial debe ser menor que el total; si se paga todo, registra una venta de contado',
            SaleErrorCode.INITIAL_PAYMENT_NOT_LESS_THAN_TOTAL,
            { total, initialPayment: paid },
          );
        }

        return {
          status: SaleStatusEnum.PENDING,
          pendingBalance: total - paid,
          payments:
            initialPayment === undefined
              ? []
              : [{ amount: paid, method: method as PaymentMethodEnum }],
        };
      },
    });
  }
}
