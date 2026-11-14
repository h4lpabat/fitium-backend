// import { ApplicationError } from 'src/application/errors/application.error';
// import { Result } from 'src/shared/result';
// import { CreateMembershipInput } from './dtos/create-membership.input';
// import { CreateMembershipOutput } from './dtos/create-membership.output';
// import { Membership } from 'src/domain/entities/membership.entity';
// import { MembershipMapper } from 'src/application/mappers/membership.mapper';
// import { UnitOfWork } from 'src/application/shared/unit-of-work';
// import {
//   ReferenceTypeEnum,
//   Transaction,
//   TransactionTypeEnum,
// } from 'src/domain/entities/transaction.entity';

// // todo: implementar logica para no crear membresia si el miembro cuenta ya con una activa

// export class CreateMembershipUseCase {
//   constructor(private readonly _unitOfWork: UnitOfWork) {}

//   public async execute(
//     command: CreateMembershipInput,
//   ): Promise<Result<CreateMembershipOutput, ApplicationError>> {
//     return this._unitOfWork.execute(
//       async ({
//         membershipRepository,
//         membershipPlanRepository,
//         customerRepository,
//         accountRepository,
//         transactionRepository,
//       }) => {
//         const existingMembership = await membershipRepository.findByDate(
//           new Date(),
//         );

//         if (existingMembership.isSuccess()) {
//           throw new ApplicationError(
//             'Error. Ya existe una membresía activa para este miembro en la fecha especificada.',
//           );
//         }

//         const accountResult = await accountRepository.findByMemberId(
//           command.memberId,
//         );

//         if (accountResult.isFailure()) {
//           throw new ApplicationError(accountResult.getError().message);
//         }

//         const account = accountResult.getValue();

//         const memberResult = await customerRepository.findById(
//           command.memberId,
//         );

//         if (memberResult.isFailure()) {
//           throw new ApplicationError(memberResult.getError().message);
//         }

//         const member = memberResult.getValue();

//         const planResult = await membershipPlanRepository.findById(
//           command.planId,
//         );

//         if (planResult.isFailure()) {
//           throw new ApplicationError(planResult.getError().message);
//         }

//         const plan = planResult.getValue();

//         const membershipDomain = Membership.create({
//           customerId: member.id,
//           planId: command.planId,
//           saleId: account.id,
//           startDate: new Date(),
//           durationDays: plan.durationDays,
//           durationMonths: plan.durationMonths,
//         });

//         if (membershipDomain.isFailure()) {
//           throw new ApplicationError(membershipDomain.getError().message);
//         }

//         const membership = membershipDomain.getValue();

//         const savedMembership = await membershipRepository.create(membership);

//         if (savedMembership.isFailure()) {
//           throw new ApplicationError(savedMembership.getError().message);
//         }

//         const transactionDomain = Transaction.create({
//           accountId: account.id,
//           type: TransactionTypeEnum.CHARGE,
//           amount: plan.price,
//           paymentMethod: null,
//           concept: 'Suscripcion por membresia',
//           referenceType: ReferenceTypeEnum.MEMBERSHIP,
//           referenceId: savedMembership.getValue().id,
//           notes: null,
//           createdBy: null,
//         });

//         if (transactionDomain.isFailure()) {
//           throw new ApplicationError(transactionDomain.getError().message);
//         }

//         const transactionResult = await transactionRepository.create(
//           transactionDomain.getValue(),
//         );

//         return MembershipMapper.toResponseDTO(savedMembership.getValue());
//       },
//     );
//   }
// }
