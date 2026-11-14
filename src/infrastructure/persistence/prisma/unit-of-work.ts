import { Injectable } from '@nestjs/common';
import {
  UnitOfWork,
  UnitOfWorkRepositories,
} from 'src/application/shared/unit-of-work';
import { PrismaService } from 'src/prisma/prisma.service';
import { PrismaCustomerRepository } from './prisma-customer.repository';
import { Result } from 'src/shared/result';
import { Prisma } from 'src/generated/prisma/client';
import { PrismaMembershipPlanRepository } from './prisma-membership-plan.repository';
import { PrismaProductRepository } from './prisma-product.repository';
import { PrismaInventoryMovementRepository } from './prisma-inventory-movement.repository';
import { PrismaUserRepository } from './prisma-user.repository';
import { PrismaSaleRepository } from './prisma-sale.repository';
import { PrismaCashRegisterRepository } from './prisma-cash-register.repository';

@Injectable()
export class PrismaUnitOfWork extends UnitOfWork {
  constructor(
    private readonly prisma: PrismaService,
    private readonly prismaUserRepository: PrismaUserRepository,
    private readonly prismaCustomerRepository: PrismaCustomerRepository,
    private readonly prismaMembershipPlanRepository: PrismaMembershipPlanRepository,
    private readonly prismaProductRepository: PrismaProductRepository,
    private readonly prismaInventoryMovementRepository: PrismaInventoryMovementRepository,
    private readonly prismaSaleRepository: PrismaSaleRepository,
    private readonly prismaCashRegisterRepository: PrismaCashRegisterRepository,
  ) {
    super();
  }

  async execute<T>(
    work: (repos: UnitOfWorkRepositories) => Promise<T>,
  ): Promise<Result<T, Error>> {
    try {
      const result = await this.prisma.$transaction(
        async (tx: Prisma.TransactionClient) => {
          const repos: UnitOfWorkRepositories = {
            userRepository: this.prismaUserRepository.withTransaction(tx),
            customerRepository:
              this.prismaCustomerRepository.withTransaction(tx),
            membershipPlanRepository:
              this.prismaMembershipPlanRepository.withTransaction(tx),
            productRepository: this.prismaProductRepository.withTransaction(tx),
            inventoryMovementRepository:
              this.prismaInventoryMovementRepository.withTransaction(tx),
            saleRepository: this.prismaSaleRepository.withTransaction(tx),
            cashRegisterRepository:
              this.prismaCashRegisterRepository.withTransaction(tx),
          };

          return await work(repos);
        },
        {
          maxWait: 5000,
          timeout: 10000,
        },
      );

      return Result.ok(result);
    } catch (error) {
      const err =
        error instanceof Error ? error : new Error('Error en la transacción');
      return Result.fail(err);
    }
  }
}
