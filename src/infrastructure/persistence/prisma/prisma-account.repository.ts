// import { Injectable } from '@nestjs/common';
// import { Account as DomainAccount } from 'src/domain/entities/account.entity';
// import { RepositoryError } from 'src/domain/errors/repository.error';
// import { AccountRepository } from 'src/domain/repositories/account.repository';
// import { Prisma, Account as PrismaAccount } from 'src/generated/prisma/client';
// import { PrismaService } from 'src/prisma/prisma.service';
// import { Result } from 'src/shared/result';

// @Injectable()
// export class PrismaAccountRepository implements AccountRepository {
//   constructor(private readonly _client: PrismaService) {}

//   withTransaction(tx: Prisma.TransactionClient): AccountRepository {
//     return new PrismaAccountRepository(tx as unknown as PrismaService);
//   }

//   async create(
//     account: DomainAccount,
//   ): Promise<Result<DomainAccount, RepositoryError>> {
//     try {
//       const createdAccount = await this._client.account.create({
//         data: {
//           memberId: account.memberId,
//         },
//       });

//       return Result.ok(this.mapToDomain(createdAccount));
//     } catch (error) {
//       return Result.fail();
//     }
//   }

//   async findById(id: string): Promise<Result<DomainAccount, RepositoryError>> {
//     try {
//       const member = await this._client.account.findUnique({
//         where: {
//           id,
//         },
//       });

//       if (!member) {
//         return Result.fail(new RepositoryError('Cuenta no encontrada'));
//       }

//       return Result.ok(this.mapToDomain(member));
//     } catch (error) {
//       console.error(error);
//       return Result.fail(new RepositoryError('Error obteniendo la cuenta'));
//     }
//   }

//   async findByMemberId(
//     memberId: string,
//   ): Promise<Result<DomainAccount, RepositoryError>> {
//     try {
//       const member = await this._client.account.findUnique({
//         where: {
//           memberId,
//         },
//       });

//       if (!member) {
//         return Result.fail(new RepositoryError('Cuenta no encontrada'));
//       }

//       return Result.ok(this.mapToDomain(member));
//     } catch (error) {
//       console.error(error);
//       return Result.fail(new RepositoryError('Error obteniendo la cuenta'));
//     }
//   }

//   private mapToDomain(prismaAccount: PrismaAccount): DomainAccount {
//     return DomainAccount.fromPersistence({
//       id: prismaAccount.id,
//       memberId: prismaAccount.memberId,
//       pendingBalance: Number(prismaAccount.pendingBalance),
//       createdAt: prismaAccount.createdAt,
//       updatedAt: prismaAccount.updatedAt,
//     });
//   }
// }
