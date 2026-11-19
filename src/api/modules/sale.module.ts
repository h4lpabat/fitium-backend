import { Module } from '@nestjs/common';
import { PrismaModule } from 'src/prisma/prisma.module';
import { AppLogger } from 'src/application/shared/app-logger';
import { UnitOfWork } from 'src/application/shared/unit-of-work';
import { CancelSaleUseCase } from 'src/application/use-cases/sale/cancel-sale.use-case';
import { CreateCashSaleUseCase } from 'src/application/use-cases/sale/create-cash-sale.use-case';
import { CreateInstallmentsSaleUseCase } from 'src/application/use-cases/sale/create-installments-sale.use-case';
import { FindAllSalesUseCase } from 'src/application/use-cases/sale/find-all-sales.use-case';
import { FindByIdSaleUseCase } from 'src/application/use-cases/sale/find-by-id-sale.use-case';
import { SaleController } from '../controllers/sale.controller';

/**
 * Las ventas se registran en una sola transacción (UnitOfWork): los
 * repositorios transaccionales (venta, caja, producto, movimientos, usuario,
 * cliente, plan, membresía) los provee PrismaModule (global). AppLogger lo
 * provee LoggingModule (global).
 */
@Module({
  imports: [PrismaModule],
  providers: [
    {
      provide: CreateCashSaleUseCase,
      useFactory: (unitOfWork: UnitOfWork, logger: AppLogger) =>
        new CreateCashSaleUseCase(unitOfWork, logger),
      inject: [UnitOfWork, AppLogger],
    },
    {
      provide: CreateInstallmentsSaleUseCase,
      useFactory: (unitOfWork: UnitOfWork, logger: AppLogger) =>
        new CreateInstallmentsSaleUseCase(unitOfWork, logger),
      inject: [UnitOfWork, AppLogger],
    },
    {
      provide: FindAllSalesUseCase,
      useFactory: (unitOfWork: UnitOfWork) =>
        new FindAllSalesUseCase(unitOfWork),
      inject: [UnitOfWork],
    },
    {
      provide: FindByIdSaleUseCase,
      useFactory: (unitOfWork: UnitOfWork) =>
        new FindByIdSaleUseCase(unitOfWork),
      inject: [UnitOfWork],
    },
    {
      provide: CancelSaleUseCase,
      useFactory: (unitOfWork: UnitOfWork, logger: AppLogger) =>
        new CancelSaleUseCase(unitOfWork, logger),
      inject: [UnitOfWork, AppLogger],
    },
  ],
  controllers: [SaleController],
  exports: [],
})
export class SaleModule {}
