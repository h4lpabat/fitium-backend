import { Module } from '@nestjs/common';
import { AppLogger } from 'src/application/shared/app-logger';
import { UnitOfWork } from 'src/application/shared/unit-of-work';
import { FindAllPaymentsUseCase } from 'src/application/use-cases/payment/find-all-payments.use-case';
import { FindByIdPaymentUseCase } from 'src/application/use-cases/payment/find-by-id-payment.use-case';
import { FindPaymentsBySaleUseCase } from 'src/application/use-cases/payment/find-payments-by-sale.use-case';
import { RegisterInstallmentPaymentUseCase } from 'src/application/use-cases/payment/register-installment-payment.use-case';
import { PrismaModule } from 'src/prisma/prisma.module';
import { PaymentController } from '../controllers/payment.controller';

/**
 * Los abonos se registran en una sola transacción (UnitOfWork): los
 * repositorios transaccionales (pago, venta, caja, usuario) los provee
 * PrismaModule (global).
 */
@Module({
  imports: [PrismaModule],
  providers: [
    {
      provide: RegisterInstallmentPaymentUseCase,
      useFactory: (unitOfWork: UnitOfWork, logger: AppLogger) =>
        new RegisterInstallmentPaymentUseCase(unitOfWork, logger),
      inject: [UnitOfWork, AppLogger],
    },
    {
      provide: FindAllPaymentsUseCase,
      useFactory: (unitOfWork: UnitOfWork) =>
        new FindAllPaymentsUseCase(unitOfWork),
      inject: [UnitOfWork],
    },
    {
      provide: FindPaymentsBySaleUseCase,
      useFactory: (unitOfWork: UnitOfWork) =>
        new FindPaymentsBySaleUseCase(unitOfWork),
      inject: [UnitOfWork],
    },
    {
      provide: FindByIdPaymentUseCase,
      useFactory: (unitOfWork: UnitOfWork) =>
        new FindByIdPaymentUseCase(unitOfWork),
      inject: [UnitOfWork],
    },
  ],
  controllers: [PaymentController],
  exports: [],
})
export class PaymentModule {}
