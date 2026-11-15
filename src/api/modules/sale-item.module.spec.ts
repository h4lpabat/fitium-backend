import { Test } from '@nestjs/testing';
import { UnitOfWork } from 'src/application/shared/unit-of-work';
import { FindByIdSaleItemUseCase } from 'src/application/use-cases/sale-item/find-by-id-sale-item.use-case';
import { FindSaleItemsBySaleUseCase } from 'src/application/use-cases/sale-item/find-sale-items-by-sale.use-case';
import { PrismaSaleItemRepository } from 'src/infrastructure/persistence/prisma/prisma-sale-item.repository';
import { PrismaUnitOfWork } from 'src/infrastructure/persistence/prisma/unit-of-work';
import { PrismaService } from 'src/prisma/prisma.service';
import { SaleItemModule } from './sale-item.module';

/** Humo de inyección de dependencias (sin BD) del módulo de detalle de ventas. */
describe('SaleItemModule (DI)', () => {
  it('resuelve los casos de uso y el UnitOfWork con el repositorio de líneas', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [SaleItemModule],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      .compile();

    for (const useCase of [
      FindSaleItemsBySaleUseCase,
      FindByIdSaleItemUseCase,
    ]) {
      expect(moduleRef.get(useCase)).toBeInstanceOf(useCase);
    }
    expect(moduleRef.get(UnitOfWork)).toBeInstanceOf(PrismaUnitOfWork);
    expect(moduleRef.get(PrismaSaleItemRepository)).toBeInstanceOf(
      PrismaSaleItemRepository,
    );
  });
});
