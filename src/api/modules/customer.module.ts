import { Module } from '@nestjs/common';
import { CustomerController } from 'src/api/controllers/customer.controller';
import { CreateCustomerUseCase } from 'src/application/use-cases/customer/create-customer.use-case';
import { PrismaCustomerRepository } from '../../infrastructure/persistence/prisma/prisma-customer.repository';
import { FindAllCustomersUseCase } from 'src/application/use-cases/customer/find-all-customers.use-case';
import { PrismaModule } from 'src/prisma/prisma.module';
import { FindByIdCustomerUseCase } from 'src/application/use-cases/customer/find-by-id-customer.use-case';
import { UpdateCustomerUseCase } from 'src/application/use-cases/customer/update-customer.use-case';
import { ChangeStatusCustomerUseCase } from 'src/application/use-cases/customer/change-status-customer.use-case';
import { GetCustomerHistoryUseCase } from 'src/application/use-cases/customer/get-customer-history.use-case';
import { PrismaSaleRepository } from 'src/infrastructure/persistence/prisma/prisma-sale.repository';
import { PrismaMembershipRepository } from 'src/infrastructure/persistence/prisma/prisma-membership.repository';
import { PrismaMembershipPlanRepository } from 'src/infrastructure/persistence/prisma/prisma-membership-plan.repository';

@Module({
  imports: [PrismaModule],
  providers: [
    {
      provide: PrismaSaleRepository,
      useClass: PrismaSaleRepository,
    },
    {
      provide: PrismaMembershipRepository,
      useClass: PrismaMembershipRepository,
    },
    {
      provide: CreateCustomerUseCase,
      useFactory: (customerRepository: PrismaCustomerRepository) => {
        return new CreateCustomerUseCase(customerRepository);
      },
      inject: [PrismaCustomerRepository],
    },
    {
      provide: UpdateCustomerUseCase,
      useFactory: (customerRepository: PrismaCustomerRepository) => {
        return new UpdateCustomerUseCase(customerRepository);
      },
      inject: [PrismaCustomerRepository],
    },
    {
      provide: ChangeStatusCustomerUseCase,
      useFactory: (customerRepository: PrismaCustomerRepository) => {
        return new ChangeStatusCustomerUseCase(customerRepository);
      },
      inject: [PrismaCustomerRepository],
    },
    {
      provide: FindAllCustomersUseCase,
      useFactory: (customerRepository: PrismaCustomerRepository) => {
        return new FindAllCustomersUseCase(customerRepository);
      },
      inject: [PrismaCustomerRepository],
    },
    {
      provide: FindByIdCustomerUseCase,
      useFactory: (customerRepository: PrismaCustomerRepository) => {
        return new FindByIdCustomerUseCase(customerRepository);
      },
      inject: [PrismaCustomerRepository],
    },
    {
      provide: GetCustomerHistoryUseCase,
      useFactory: (
        customerRepository: PrismaCustomerRepository,
        saleRepository: PrismaSaleRepository,
        membershipRepository: PrismaMembershipRepository,
        membershipPlanRepository: PrismaMembershipPlanRepository,
      ) => {
        return new GetCustomerHistoryUseCase(
          customerRepository,
          saleRepository,
          membershipRepository,
          membershipPlanRepository,
        );
      },
      inject: [
        PrismaCustomerRepository,
        PrismaSaleRepository,
        PrismaMembershipRepository,
        PrismaMembershipPlanRepository,
      ],
    },
  ],
  controllers: [CustomerController],
})
export class CustomerModule {}
