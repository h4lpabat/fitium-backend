import { Test } from '@nestjs/testing';
import { AppLogger } from 'src/application/shared/app-logger';
import { UnitOfWork } from 'src/application/shared/unit-of-work';
import { FindAllPaymentsUseCase } from 'src/application/use-cases/payment/find-all-payments.use-case';
import { FindByIdPaymentUseCase } from 'src/application/use-cases/payment/find-by-id-payment.use-case';
import { FindPaymentsBySaleUseCase } from 'src/application/use-cases/payment/find-payments-by-sale.use-case';
import { RegisterInstallmentPaymentUseCase } from 'src/application/use-cases/payment/register-installment-payment.use-case';
import { PrismaUnitOfWork } from 'src/infrastructure/persistence/prisma/unit-of-work';
import { PrismaService } from 'src/prisma/prisma.service';
import { LoggingModule } from 'src/infrastructure/logging/logging.module';
import { PaymentModule } from './payment.module';

/** Humo de inyección de dependencias (sin BD) del módulo de pagos. */
describe('PaymentModule (DI)', () => {
  it('resuelve los casos de uso y el UnitOfWork con el repositorio de pagos', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [LoggingModule, PaymentModule],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      .compile();

    for (const useCase of [
      RegisterInstallmentPaymentUseCase,
      FindAllPaymentsUseCase,
      FindPaymentsBySaleUseCase,
      FindByIdPaymentUseCase,
    ]) {
      expect(moduleRef.get(useCase)).toBeInstanceOf(useCase);
    }
    expect(moduleRef.get(UnitOfWork)).toBeInstanceOf(PrismaUnitOfWork);
  });

  it('inyecta el AppLogger global en el caso de uso de abonos', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [LoggingModule, PaymentModule],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      .compile();

    const useCase = moduleRef.get(RegisterInstallmentPaymentUseCase);
    expect((useCase as unknown as { logger: unknown }).logger).toBe(
      moduleRef.get(AppLogger),
    );
  });
});
