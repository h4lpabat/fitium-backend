import { Module } from '@nestjs/common';
import { PrismaModule } from 'src/prisma/prisma.module';
import { PrismaSaleRepository } from 'src/infrastructure/persistence/prisma/prisma-sale.repository';
import { CreateCashSaleUseCase } from 'src/application/use-cases/sale/create-cash-sale.use-case';
import { PrismaCashRegisterRepository } from 'src/infrastructure/persistence/prisma/prisma-cash-register.repository';
import { PrismaUserRepository } from 'src/infrastructure/persistence/prisma/prisma-user.repository';
import { PrismaCustomerRepository } from 'src/infrastructure/persistence/prisma/prisma-customer.repository';
import { SaleController } from '../controllers/sale.controller';
import { CreateInstallmentsSaleUseCase } from 'src/application/use-cases/sale/create-installments-sale.use-case';

@Module({
  imports: [PrismaModule],
  providers: [
    {
      provide: PrismaSaleRepository,
      useClass: PrismaSaleRepository,
    },
    {
      provide: PrismaCashRegisterRepository,
      useClass: PrismaCashRegisterRepository,
    },
    {
      provide: PrismaUserRepository,
      useClass: PrismaUserRepository,
    },
    {
      provide: PrismaCustomerRepository,
      useClass: PrismaCustomerRepository,
    },
    {
      provide: CreateCashSaleUseCase,
      useFactory: (
        saleRepository: PrismaSaleRepository,
        cashRegisterRepository: PrismaCashRegisterRepository,
        userRepository: PrismaUserRepository,
        customerRepository: PrismaCustomerRepository,
      ) => {
        return new CreateCashSaleUseCase(
          saleRepository,
          cashRegisterRepository,
          userRepository,
          customerRepository,
        );
      },
      inject: [
        PrismaSaleRepository,
        PrismaCashRegisterRepository,
        PrismaUserRepository,
        PrismaCustomerRepository,
      ],
    },
    {
      provide: CreateInstallmentsSaleUseCase,
      useFactory: (
        saleRepository: PrismaSaleRepository,
        cashRegisterRepository: PrismaCashRegisterRepository,
        userRepository: PrismaUserRepository,
        customerRepository: PrismaCustomerRepository,
      ) => {
        return new CreateInstallmentsSaleUseCase(
          saleRepository,
          cashRegisterRepository,
          userRepository,
          customerRepository,
        );
      },
      inject: [
        PrismaSaleRepository,
        PrismaCashRegisterRepository,
        PrismaUserRepository,
        PrismaCustomerRepository,
      ],
    },
  ],
  controllers: [SaleController],
  exports: [],
})
export class SaleModule {}
