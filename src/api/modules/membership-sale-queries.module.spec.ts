import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { Test } from '@nestjs/testing';
import { AppLogger } from 'src/application/shared/app-logger';
import { UnitOfWork } from 'src/application/shared/unit-of-work';
import { FindAllMembershipsUseCase } from 'src/application/use-cases/membership/find-all-memberships.use-case';
import { FindByIdMembershipUseCase } from 'src/application/use-cases/membership/find-by-id-membership.use-case';
import { FindMembershipsByCustomerUseCase } from 'src/application/use-cases/membership/find-memberships-by-customer.use-case';
import { CancelSaleUseCase } from 'src/application/use-cases/sale/cancel-sale.use-case';
import { CreateCashSaleUseCase } from 'src/application/use-cases/sale/create-cash-sale.use-case';
import { CreateInstallmentsSaleUseCase } from 'src/application/use-cases/sale/create-installments-sale.use-case';
import { FindAllSalesUseCase } from 'src/application/use-cases/sale/find-all-sales.use-case';
import { FindByIdSaleUseCase } from 'src/application/use-cases/sale/find-by-id-sale.use-case';
import { LoggingModule } from 'src/infrastructure/logging/logging.module';
import { PrismaMembershipRepository } from 'src/infrastructure/persistence/prisma/prisma-membership.repository';
import { PrismaUnitOfWork } from 'src/infrastructure/persistence/prisma/unit-of-work';
import { PrismaService } from 'src/prisma/prisma.service';
import { readFileSync } from 'fs';
import { join } from 'path';
import { MembershipController } from '../controllers/membership.controller';
import { MembershipModule } from './membership.module';
import { SaleModule } from './sale.module';

/** Rutas GET declaradas en un controlador, en orden de declaración. */
function getRoutes(controller: object): string[] {
  const proto = (controller as { prototype: object }).prototype;
  return Object.getOwnPropertyNames(proto)
    .map((name) => (proto as Record<string, unknown>)[name])
    .filter(
      (handler): handler is object =>
        typeof handler === 'function' &&
        Reflect.getMetadata(METHOD_METADATA, handler) !== undefined,
    )
    .map((handler) => {
      const method = Reflect.getMetadata(METHOD_METADATA, handler);
      const path = Reflect.getMetadata(PATH_METADATA, handler);
      return `${RequestMethod[method]} ${path}`;
    });
}

/** Humo de inyección de dependencias (sin BD) de membresías y consultas de ventas. */
describe('MembershipModule / SaleModule consultas (DI)', () => {
  it('resuelve los casos de uso y el UnitOfWork con el repositorio de membresías', async () => {
    const moduleRef = await Test.createTestingModule({
      // LoggingModule es global en AppModule (AppLogger).
      imports: [LoggingModule, MembershipModule, SaleModule],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      .compile();

    for (const useCase of [
      FindAllMembershipsUseCase,
      FindMembershipsByCustomerUseCase,
      FindByIdMembershipUseCase,
      FindAllSalesUseCase,
      FindByIdSaleUseCase,
    ]) {
      expect(moduleRef.get(useCase)).toBeInstanceOf(useCase);
    }
    expect(moduleRef.get(UnitOfWork)).toBeInstanceOf(PrismaUnitOfWork);
    expect(moduleRef.get(PrismaMembershipRepository)).toBeInstanceOf(
      PrismaMembershipRepository,
    );
  });

  it('SaleModule inyecta el AppLogger global en los casos de uso que escriben', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [LoggingModule, SaleModule],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      .compile();

    const logger = moduleRef.get(AppLogger);
    for (const useCase of [
      CreateCashSaleUseCase,
      CreateInstallmentsSaleUseCase,
      CancelSaleUseCase,
    ]) {
      expect(
        (moduleRef.get(useCase) as unknown as { logger: unknown }).logger,
      ).toBe(logger);
    }
  });

  it('membresías: solo lectura y `customer/:customerId` antes de `:id`', () => {
    const routes = getRoutes(MembershipController);
    expect(routes).toEqual(['GET /', 'GET customer/:customerId', 'GET :id']);
  });

  // AppModule no se puede importar en Jest (@nestjs/config se publica como
  // ESM), así que se comprueba el registro en el código fuente.
  it('AppModule registra MembershipModule', () => {
    const source = readFileSync(join(__dirname, '../../app.module.ts'), 'utf8');
    expect(source).toContain(
      "import { MembershipModule } from './api/modules/membership.module';",
    );
    expect(source).toMatch(/imports:\s*\[[^\]]*\bMembershipModule,/);
  });
});
