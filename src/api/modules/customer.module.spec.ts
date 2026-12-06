import { Test } from '@nestjs/testing';
import { ChangeStatusCustomerUseCase } from 'src/application/use-cases/customer/change-status-customer.use-case';
import { CreateCustomerUseCase } from 'src/application/use-cases/customer/create-customer.use-case';
import { FindAllCustomersUseCase } from 'src/application/use-cases/customer/find-all-customers.use-case';
import { FindByIdCustomerUseCase } from 'src/application/use-cases/customer/find-by-id-customer.use-case';
import { GetCustomerHistoryUseCase } from 'src/application/use-cases/customer/get-customer-history.use-case';
import { UpdateCustomerUseCase } from 'src/application/use-cases/customer/update-customer.use-case';
import { PrismaMembershipRepository } from 'src/infrastructure/persistence/prisma/prisma-membership.repository';
import { PrismaSaleRepository } from 'src/infrastructure/persistence/prisma/prisma-sale.repository';
import { PrismaModule } from 'src/prisma/prisma.module';
import { PrismaService } from 'src/prisma/prisma.service';
import { CustomerController } from '../controllers/customer.controller';
import { CustomerModule } from './customer.module';

/** DI smoke test (no database) of the customers module. */
describe('CustomerModule (DI)', () => {
  async function compileModule() {
    return Test.createTestingModule({
      imports: [PrismaModule, CustomerModule],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      .compile();
  }

  it('resolves the controller and every customer use case', async () => {
    const moduleRef = await compileModule();

    for (const useCase of [
      CreateCustomerUseCase,
      UpdateCustomerUseCase,
      ChangeStatusCustomerUseCase,
      FindAllCustomersUseCase,
      FindByIdCustomerUseCase,
      GetCustomerHistoryUseCase,
    ]) {
      expect(moduleRef.get(useCase)).toBeInstanceOf(useCase);
    }
    expect(moduleRef.get(CustomerController)).toBeInstanceOf(
      CustomerController,
    );
  });

  it('builds the history use case with the shared (global PrismaModule) sale and membership repositories', async () => {
    const moduleRef = await compileModule();
    const prismaModule = moduleRef.select(PrismaModule);
    const history = moduleRef.get(GetCustomerHistoryUseCase) as unknown as {
      _saleRepository: unknown;
      _membershipRepository: unknown;
    };

    expect(history._saleRepository).toBe(
      prismaModule.get(PrismaSaleRepository, { strict: true }),
    );
    expect(history._membershipRepository).toBe(
      prismaModule.get(PrismaMembershipRepository, { strict: true }),
    );
  });
});
