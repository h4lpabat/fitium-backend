import { Module } from '@nestjs/common';
import { UnitOfWork } from 'src/application/shared/unit-of-work';
import { FindByIdSaleItemUseCase } from 'src/application/use-cases/sale-item/find-by-id-sale-item.use-case';
import { FindSaleItemsBySaleUseCase } from 'src/application/use-cases/sale-item/find-sale-items-by-sale.use-case';
import { PrismaModule } from 'src/prisma/prisma.module';
import { SaleItemController } from '../controllers/sale-item.controller';

/**
 * Consultas del detalle de ventas. Pasan por el UnitOfWork (como las de
 * pagos) para leer venta y líneas en la misma transacción; los repositorios
 * los provee PrismaModule (global).
 */
@Module({
  imports: [PrismaModule],
  providers: [
    {
      provide: FindSaleItemsBySaleUseCase,
      useFactory: (unitOfWork: UnitOfWork) =>
        new FindSaleItemsBySaleUseCase(unitOfWork),
      inject: [UnitOfWork],
    },
    {
      provide: FindByIdSaleItemUseCase,
      useFactory: (unitOfWork: UnitOfWork) =>
        new FindByIdSaleItemUseCase(unitOfWork),
      inject: [UnitOfWork],
    },
  ],
  controllers: [SaleItemController],
  exports: [],
})
export class SaleItemModule {}
