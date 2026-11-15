import { Module } from '@nestjs/common';
import { UnitOfWork } from 'src/application/shared/unit-of-work';
import { FindAllMembershipsUseCase } from 'src/application/use-cases/membership/find-all-memberships.use-case';
import { FindByIdMembershipUseCase } from 'src/application/use-cases/membership/find-by-id-membership.use-case';
import { FindMembershipsByCustomerUseCase } from 'src/application/use-cases/membership/find-memberships-by-customer.use-case';
import { PrismaModule } from 'src/prisma/prisma.module';
import { MembershipController } from '../controllers/membership.controller';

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
  ],
  controllers: [MembershipController],
  exports: [],
})
export class MembershipModule {}
