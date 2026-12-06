import { Module } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { AppLogger } from 'src/application/shared/app-logger';
import { UnitOfWork } from 'src/application/shared/unit-of-work';
import { ExpireOverdueMembershipsUseCase } from 'src/application/use-cases/membership/expire-overdue-memberships.use-case';
import { FindAllMembershipsUseCase } from 'src/application/use-cases/membership/find-all-memberships.use-case';
import { FindByIdMembershipUseCase } from 'src/application/use-cases/membership/find-by-id-membership.use-case';
import { FindMembershipsByCustomerUseCase } from 'src/application/use-cases/membership/find-memberships-by-customer.use-case';
import { PrismaModule } from 'src/prisma/prisma.module';
import { MembershipController } from '../controllers/membership.controller';
import { MembershipExpirationJob } from '../jobs/membership-expiration.job';

/**
 * Consultas de membresías. Pasan por el UnitOfWork: expiran las vencidas y
 * leen en la misma transacción. Los repositorios los provee PrismaModule
 * (global).
 */
@Module({
  imports: [PrismaModule],
  providers: [
    {
      provide: FindAllMembershipsUseCase,
      useFactory: (unitOfWork: UnitOfWork) =>
        new FindAllMembershipsUseCase(unitOfWork),
      inject: [UnitOfWork],
    },
    {
      provide: FindMembershipsByCustomerUseCase,
      useFactory: (unitOfWork: UnitOfWork) =>
        new FindMembershipsByCustomerUseCase(unitOfWork),
      inject: [UnitOfWork],
    },
    {
      provide: FindByIdMembershipUseCase,
      useFactory: (unitOfWork: UnitOfWork) =>
        new FindByIdMembershipUseCase(unitOfWork),
      inject: [UnitOfWork],
    },
    {
      provide: ExpireOverdueMembershipsUseCase,
      useFactory: (unitOfWork: UnitOfWork) =>
        new ExpireOverdueMembershipsUseCase(unitOfWork),
      inject: [UnitOfWork],
    },
    // Cron diario + puesta al día al arrancar. Requiere
    // ScheduleModule.forRoot() en AppModule para que el @Cron se registre; si
    // falta, SchedulerRegistry no existe (opcional) y el job lo registra como
    // error `membership.expiration.not_scheduled`. AppLogger lo provee
    // LoggingModule (global).
    {
      provide: MembershipExpirationJob,
      useFactory: (
        useCase: ExpireOverdueMembershipsUseCase,
        logger: AppLogger,
        schedulerRegistry?: SchedulerRegistry,
      ) => new MembershipExpirationJob(useCase, logger, schedulerRegistry),
      inject: [
        ExpireOverdueMembershipsUseCase,
        AppLogger,
        { token: SchedulerRegistry, optional: true },
      ],
    },
  ],
  controllers: [MembershipController],
  exports: [],
})
export class MembershipModule {}
