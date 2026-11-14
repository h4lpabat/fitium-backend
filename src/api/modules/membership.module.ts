// import { Module } from '@nestjs/common';
// import { PrismaModule } from 'src/prisma/prisma.module';
// import { PrismaUnitOfWork } from 'src/infrastructure/persistence/prisma/unit-of-work';
// import { CreateMembershipUseCase } from 'src/application/use-cases/membership/create-membership.use-case';
// import { PrismaMembershipRepository } from 'src/infrastructure/persistence/prisma/prisma-membership.repository';
// import { FindAllMembershipUseCase } from 'src/application/use-cases/membership/find-all-membership.use-case';
// import { FindAllMembershipByMemberUseCase } from 'src/application/use-cases/membership/find-all-membership-by-member.use-case';
// import { PrismaCustomerRepository } from 'src/infrastructure/persistence/prisma/prisma-customer.repository';
// import { MembershipController } from '../controllers/membership.controller';

// @Module({
//   imports: [PrismaModule],
//   providers: [
//     {
//       provide: PrismaUnitOfWork,
//       useClass: PrismaUnitOfWork,
//     },
//     {
//       provide: CreateMembershipUseCase,
//       useFactory: (unitOfWork: PrismaUnitOfWork) => {
//         return new CreateMembershipUseCase(unitOfWork);
//       },
//       inject: [PrismaUnitOfWork],
//     },
//     {
//       provide: FindAllMembershipUseCase,
//       useFactory: (membershipRepository: PrismaMembershipRepository) => {
//         return new FindAllMembershipUseCase(membershipRepository);
//       },
//       inject: [PrismaMembershipRepository],
//     },
//     {
//       provide: FindAllMembershipByMemberUseCase,
//       useFactory: (
//         membershipRepository: PrismaMembershipRepository,
//         memberRepository: PrismaCustomerRepository,
//       ) => {
//         return new FindAllMembershipByMemberUseCase(
//           membershipRepository,
//           memberRepository,
//         );
//       },
//       inject: [PrismaMembershipRepository, PrismaCustomerRepository],
//     },
//   ],
//   controllers: [MembershipController],
// })
// export class MembershipModule {}
