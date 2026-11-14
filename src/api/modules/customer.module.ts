import { Module } from '@nestjs/common';
import { CustomerController } from 'src/api/controllers/customer.controller';
import { CreateCustomerUseCase } from 'src/application/use-cases/customer/create-customer.use-case';
import { PrismaCustomerRepository } from '../../infrastructure/persistence/prisma/prisma-customer.repository';
import { FindAllCustomersUseCase } from 'src/application/use-cases/customer/find-all-customers.use-case';
import { PrismaModule } from 'src/prisma/prisma.module';
import { FindByIdCustomerUseCase } from 'src/application/use-cases/customer/find-by-id-customer.use-case';
import { UpdateCustomerUseCase } from 'src/application/use-cases/customer/update-customer.use-case';
import { ChangeStatusCustomerUseCase } from 'src/application/use-cases/customer/change-status-customer.use-case';

@Module({
  imports: [PrismaModule],
  providers: [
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
  ],
  controllers: [CustomerController],
})
export class CustomerModule {}
