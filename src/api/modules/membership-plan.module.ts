import { Module } from '@nestjs/common';
import { CreateMembershipPlanUseCase } from 'src/application/use-cases/membership-plan/create-membership-plan.use-case';
import { FindAllMembershipPlanUseCase } from 'src/application/use-cases/membership-plan/find-all-membership-plan';
import { UpdateMembershipPlanUseCase } from 'src/application/use-cases/membership-plan/update-membership-plan.use-case';
import { PrismaMembershipPlanRepository } from 'src/infrastructure/persistence/prisma/prisma-membership-plan.repository';
import { PrismaModule } from 'src/prisma/prisma.module';
import { MembershipPlanController } from '../controllers/membership-plan.controller';
import { ChangeStatusMembershipPlanUseCase } from 'src/application/use-cases/membership-plan/change-status-membership-plan.use-case';

@Module({
  imports: [PrismaModule],
  providers: [
    {
      provide: CreateMembershipPlanUseCase,
      useFactory: (
        membershipPlanRepository: PrismaMembershipPlanRepository,
      ) => {
        return new CreateMembershipPlanUseCase(membershipPlanRepository);
      },
      inject: [PrismaMembershipPlanRepository],
    },
    {
      provide: UpdateMembershipPlanUseCase,
      useFactory: (
        membershipPlanRepository: PrismaMembershipPlanRepository,
      ) => {
        return new UpdateMembershipPlanUseCase(membershipPlanRepository);
      },
      inject: [PrismaMembershipPlanRepository],
    },
    {
      provide: ChangeStatusMembershipPlanUseCase,
      useFactory: (
        membershipPlanRepository: PrismaMembershipPlanRepository,
      ) => {
        return new ChangeStatusMembershipPlanUseCase(membershipPlanRepository);
      },
      inject: [PrismaMembershipPlanRepository],
    },
    {
      provide: FindAllMembershipPlanUseCase,
      useFactory: (
        membershipPlanRepository: PrismaMembershipPlanRepository,
      ) => {
        return new FindAllMembershipPlanUseCase(membershipPlanRepository);
      },
      inject: [PrismaMembershipPlanRepository],
    },
  ],
  controllers: [MembershipPlanController],
})
export class MembershipPlanModule {}
