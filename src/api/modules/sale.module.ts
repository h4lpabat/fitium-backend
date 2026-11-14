import { Module } from '@nestjs/common';
import { PrismaModule } from 'src/prisma/prisma.module';
import { UnitOfWork } from 'src/application/shared/unit-of-work';
import { CreateCashSaleUseCase } from 'src/application/use-cases/sale/create-cash-sale.use-case';
import { CreateInstallmentsSaleUseCase } from 'src/application/use-cases/sale/create-installments-sale.use-case';
import { SaleController } from '../controllers/sale.controller';

/**
 * Las ventas se registran en una sola transacción (UnitOfWork): los
 * repositorios transaccionales (venta, caja, producto, movimientos, usuario,
 * cliente) los provee PrismaModule (global).
 */
@Module({
  imports: [PrismaModule],
  providers: [
    {
      provide: CreateCashSaleUseCase,
      useFactory: (unitOfWork: UnitOfWork) =>
        new CreateCashSaleUseCase(unitOfWork),
      inject: [UnitOfWork],
    },
    {
      provide: CreateInstallmentsSaleUseCase,
      useFactory: (unitOfWork: UnitOfWork) =>
        new CreateInstallmentsSaleUseCase(unitOfWork),
      inject: [UnitOfWork],
    },
  ],
  controllers: [SaleController],
  exports: [],
})
export class SaleModule {}
