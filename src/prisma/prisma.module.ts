import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service';
import { PrismaCustomerRepository } from 'src/infrastructure/persistence/prisma/prisma-customer.repository';
import { PrismaUnitOfWork } from 'src/infrastructure/persistence/prisma/unit-of-work';
import { UnitOfWork } from 'src/application/shared/unit-of-work';
import { PrismaMembershipPlanRepository } from 'src/infrastructure/persistence/prisma/prisma-membership-plan.repository';
import { PrismaUserRepository } from 'src/infrastructure/persistence/prisma/prisma-user.repository';
import { PrismaUserSessionRepository } from 'src/infrastructure/persistence/prisma/prisma-user-session.repository';
import { PrismaProductRepository } from 'src/infrastructure/persistence/prisma/prisma-product.repository';
import { PrismaInventoryMovementRepository } from 'src/infrastructure/persistence/prisma/prisma-inventory-movement.repository';
import { PrismaSaleRepository } from 'src/infrastructure/persistence/prisma/prisma-sale.repository';
import { PrismaCashRegisterRepository } from 'src/infrastructure/persistence/prisma/prisma-cash-register.repository';
import { PrismaPaymentRepository } from 'src/infrastructure/persistence/prisma/prisma-payment.repository';
import { PrismaSaleItemRepository } from 'src/infrastructure/persistence/prisma/prisma-sale-item.repository';
import { PrismaMembershipRepository } from 'src/infrastructure/persistence/prisma/prisma-membership.repository';
import { PrismaDashboardRepository } from 'src/infrastructure/persistence/prisma/prisma-dashboard.repository';
import { PrismaPasswordResetTokenRepository } from 'src/infrastructure/persistence/prisma/prisma-password-reset-token.repository';

@Global()
@Module({
  providers: [
    PrismaService,
    PrismaCustomerRepository,
    PrismaMembershipPlanRepository,
    PrismaUserRepository,
    PrismaUserSessionRepository,
    PrismaProductRepository,
    PrismaInventoryMovementRepository,
    PrismaSaleRepository,
    PrismaCashRegisterRepository,
    PrismaPaymentRepository,
    PrismaSaleItemRepository,
    PrismaMembershipRepository,
    PrismaDashboardRepository,
    PrismaPasswordResetTokenRepository,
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
    PrismaUserSessionRepository,
    PrismaProductRepository,
    PrismaInventoryMovementRepository,
    PrismaSaleRepository,
    PrismaCashRegisterRepository,
    PrismaPaymentRepository,
    PrismaSaleItemRepository,
    PrismaMembershipRepository,
    PrismaDashboardRepository,
    PrismaPasswordResetTokenRepository,
  ],
})
export class PrismaModule {}
