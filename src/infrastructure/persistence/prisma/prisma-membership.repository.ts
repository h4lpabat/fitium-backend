// import { Injectable } from '@nestjs/common';
// import { Membership as DomainMembership } from 'src/domain/entities/membership.entity';
// import { MembershipStatusEnum } from 'src/domain/enums/membership-status.enum';
// import { RepositoryError } from 'src/domain/errors/repository.error';
// import { MembershipRepository } from 'src/domain/repositories/membership.repository';
// import {
//   Membership as PrismaMembership,
//   Prisma,
//   MembershipStatus,
// } from 'src/generated/prisma/client';
// import { PrismaService } from 'src/prisma/prisma.service';
// import { Result } from 'src/shared/result';

// @Injectable()
// export class PrismaMembershipRepository implements MembershipRepository {
//   constructor(private readonly _client: PrismaService) {}

//   withTransaction(tx: Prisma.TransactionClient): MembershipRepository {
//     return new PrismaMembershipRepository(tx as unknown as PrismaService);
//   }

//   async create(
//     membership: DomainMembership,
//   ): Promise<Result<DomainMembership, RepositoryError>> {
//     try {
//       const createdMembership = await this._client.membership.create({
//         data: {
//           memberId: membership.memberId,
//           planId: membership.planId,
//           startDate: new Date(),
//           endDate: membership.endDate,
//         },
//       });

//       return Result.ok(this.mapToDomain(createdMembership));
//     } catch (error) {
//       console.log(error);
//       return Result.fail(
//         new RepositoryError('Error. La membresia no se pudo crear'),
//       );
//     }
//   }

//   async findAll(): Promise<Result<DomainMembership[], RepositoryError>> {
//     try {
//       const memberships = await this._client.membership.findMany();

//       return Result.ok(memberships.map(this.mapToDomain));
//     } catch (error) {
//       return Result.fail(
//         new RepositoryError('Error. Las membresias no se pudieron obtener'),
//       );
//     }
//   }

//   async findAllByMemberId(
//     memberId: string,
//   ): Promise<Result<DomainMembership[], RepositoryError>> {
//     try {
//       const memberships = await this._client.membership.findMany({
//         where: {
//           memberId,
//         },
//       });

//       return Result.ok(memberships.map(this.mapToDomain));
//     } catch (error) {
//       return Result.fail(
//         new RepositoryError('Error. Las membresias no se pudieron obtener'),
//       );
//     }
//   }

//   async findByDate(
//     date: Date,
//   ): Promise<Result<DomainMembership, RepositoryError>> {
//     try {
//       console.log('BUSCANDO MEMBRESIA POR FECHA', date);

//       const membership = await this._client.membership.findFirst({
//         where: {
//           startDate: {
//             lte: date,
//           },
//           AND: {
//             endDate: {
//               gt: date,
//             },
//           },
//         },
//       });

//       console.log('resultado', membership);

//       return Result.ok(this.mapToDomain(membership));
//     } catch (error) {
//       return Result.fail(
//         new RepositoryError('Error. La membresia no se pudo obtener'),
//       );
//     }
//   }

//   private mapToDomain(membership: PrismaMembership): DomainMembership {
//     return DomainMembership.fromPersistence({
//       id: membership.id,
//       memberId: membership.memberId,
//       planId: membership.planId,
//       startDate: membership.startDate,
//       endDate: membership.endDate,
//       status: this.mapToStatusDomain(membership.status),
//       createdBy: membership.createdBy,
//       createdAt: membership.createdAt,
//       updatedAt: membership.updatedAt,
//     });
//   }

//   private mapToStatusDomain(status: MembershipStatus): MembershipStatusEnum {
//     return STATUS_DOMAIN_MAPPER[status];
//   }
// }

// const STATUS_DOMAIN_MAPPER: Record<MembershipStatus, MembershipStatusEnum> = {
//   [MembershipStatus.active]: MembershipStatusEnum.ACTIVE,
//   [MembershipStatus.cancelled]: MembershipStatusEnum.CANCELLED,
//   [MembershipStatus.expired]: MembershipStatusEnum.EXPIRED,
// };
