import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service';
import { PrismaCustomerRepository } from 'src/infrastructure/persistence/prisma/prisma-customer.repository';
import { PrismaUnitOfWork } from 'src/infrastructure/persistence/prisma/unit-of-work';
import { UnitOfWork } from 'src/application/shared/unit-of-work';
import { PrismaMembershipPlanRepository } from 'src/infrastructure/persistence/prisma/prisma-membership-plan.repository';
import { PrismaUserRepository } from 'src/infrastructure/persistence/prisma/prisma-user.repository';
import { PrismaProductRepository } from 'src/infrastructure/persistence/prisma/prisma-product.repository';
import { PrismaInventoryMovementRepository } from 'src/infrastructure/persistence/prisma/prisma-inventory-movement.repository';

@Global()
@Module({
  providers: [
    PrismaService,
    PrismaCustomerRepository,
    PrismaMembershipPlanRepository,
    PrismaUserRepository,
    PrismaProductRepository,
    PrismaInventoryMovementRepository,
    {
      provide: UnitOfWork,
      useClass: PrismaUnitOfWork,
    },
  ],
  exports: [
    PrismaService,
    UnitOfWork,
    PrismaCustomerRepository,
    PrismaMembershipPlanRepository,
    PrismaUserRepository,
    PrismaProductRepository,
    PrismaInventoryMovementRepository,
  ],
})
export class PrismaModule {}
