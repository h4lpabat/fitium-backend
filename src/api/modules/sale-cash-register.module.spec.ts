import { Test } from '@nestjs/testing';
import { UnitOfWork } from 'src/application/shared/unit-of-work';
import { CloseCashRegisterUseCase } from 'src/application/use-cases/cash-register/close-cash-register.use-case';
import { OpenCashRegisterUseCase } from 'src/application/use-cases/cash-register/open-cash-register.use-case';
import { CancelSaleUseCase } from 'src/application/use-cases/sale/cancel-sale.use-case';
import { CreateCashSaleUseCase } from 'src/application/use-cases/sale/create-cash-sale.use-case';
import { CreateInstallmentsSaleUseCase } from 'src/application/use-cases/sale/create-installments-sale.use-case';
import { PrismaUnitOfWork } from 'src/infrastructure/persistence/prisma/unit-of-work';
import { PrismaService } from 'src/prisma/prisma.service';
import { CashRegisterModule } from './cash-register.module';
import { SaleModule } from './sale.module';
import { LoggingModule } from 'src/infrastructure/logging/logging.module';

/**
 * Humo de inyección de dependencias (sin BD): los módulos de venta y caja
 * resuelven sus casos de uso y el UnitOfWork con los repositorios nuevos.
 */
describe('SaleModule / CashRegisterModule (DI)', () => {
  it('resuelve los casos de uso y el UnitOfWork transaccional', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [LoggingModule, SaleModule, CashRegisterModule],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      .compile();

    expect(moduleRef.get(CreateCashSaleUseCase)).toBeInstanceOf(
      CreateCashSaleUseCase,
    );
    expect(moduleRef.get(CreateInstallmentsSaleUseCase)).toBeInstanceOf(
      CreateInstallmentsSaleUseCase,
    );
    expect(moduleRef.get(CancelSaleUseCase)).toBeInstanceOf(CancelSaleUseCase);
    expect(moduleRef.get(CloseCashRegisterUseCase)).toBeInstanceOf(
      CloseCashRegisterUseCase,
    );
    expect(moduleRef.get(OpenCashRegisterUseCase)).toBeInstanceOf(
      OpenCashRegisterUseCase,
    );
    expect(moduleRef.get(UnitOfWork)).toBeInstanceOf(PrismaUnitOfWork);
  });
});
