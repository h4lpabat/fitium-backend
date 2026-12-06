import { Module } from '@nestjs/common';
import { OpenCashRegisterUseCase } from 'src/application/use-cases/cash-register/open-cash-register.use-case';
import { FindAllCashRegisterUseCase } from 'src/application/use-cases/cash-register/find-all-cash-register.use-case';
import { FindOpenCashRegisterUseCase } from 'src/application/use-cases/cash-register/find-open-cash-register.use-case';
import { PrismaCashRegisterRepository } from 'src/infrastructure/persistence/prisma/prisma-cash-register.repository';
import { PrismaModule } from 'src/prisma/prisma.module';
import { AppLogger } from 'src/application/shared/app-logger';
import { UnitOfWork } from 'src/application/shared/unit-of-work';
import { CashRegisterController } from '../controllers/cash-register.controller';
import { CloseCashRegisterUseCase } from 'src/application/use-cases/cash-register/close-cash-register.use-case';
import { FindByIdCashRegisterUseCase } from 'src/application/use-cases/cash-register/find-by-id-cash-register.use-case';
import { GetCashRegisterSummaryUseCase } from 'src/application/use-cases/cash-register/get-cash-register-summary.use-case';

@Module({
  imports: [PrismaModule],
  providers: [
    {
      provide: PrismaCashRegisterRepository,
      useClass: PrismaCashRegisterRepository,
    },
    {
      provide: OpenCashRegisterUseCase,
      useFactory: (
        cashRegisterRepository: PrismaCashRegisterRepository,
        logger: AppLogger,
      ) => new OpenCashRegisterUseCase(cashRegisterRepository, logger),
      inject: [PrismaCashRegisterRepository, AppLogger],
    },
    {
      provide: CloseCashRegisterUseCase,
      // El cierre (UPDATE condicional + SUM + expectedAmount) va en una
      // transacción: usa el UnitOfWork global de PrismaModule.
      useFactory: (unitOfWork: UnitOfWork, logger: AppLogger) =>
        new CloseCashRegisterUseCase(unitOfWork, logger),
      inject: [UnitOfWork, AppLogger],
    },
    {
      provide: FindAllCashRegisterUseCase,
      useFactory: (cashRegisterRepository: PrismaCashRegisterRepository) =>
        new FindAllCashRegisterUseCase(cashRegisterRepository),
      inject: [PrismaCashRegisterRepository],
    },
    {
      provide: FindByIdCashRegisterUseCase,
      useFactory: (cashRegisterRepository: PrismaCashRegisterRepository) =>
        new FindByIdCashRegisterUseCase(cashRegisterRepository),
      inject: [PrismaCashRegisterRepository],
    },
    {
      provide: GetCashRegisterSummaryUseCase,
      useFactory: (cashRegisterRepository: PrismaCashRegisterRepository) =>
        new GetCashRegisterSummaryUseCase(cashRegisterRepository),
      inject: [PrismaCashRegisterRepository],
    },
    {
      provide: FindOpenCashRegisterUseCase,
      useFactory: (cashRegisterRepository: PrismaCashRegisterRepository) =>
        new FindOpenCashRegisterUseCase(cashRegisterRepository),
      inject: [PrismaCashRegisterRepository],
    },
  ],
  controllers: [CashRegisterController],
  exports: [],
})
export class CashRegisterModule {}
