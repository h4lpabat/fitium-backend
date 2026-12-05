import { Injectable } from '@nestjs/common';
import { Membership as DomainMembership } from 'src/domain/entities/membership.entity';
import { MembershipStatusEnum } from 'src/domain/enums/membership-status.enum';
import {
  RepositoryError,
  RepositoryErrorMeta,
  RepositoryOperation,
} from 'src/domain/errors/repository.error';
import { MembershipRepository } from 'src/domain/repositories/membership.repository';
import {
  Membership as PrismaMembership,
  MembershipStatus,
} from 'src/generated/prisma/client';
import { PrismaService } from 'src/prisma/prisma.service';
import { UUID_PATTERN } from 'src/shared/constants';
import { Result } from 'src/shared/result';
import { mapPrismaError } from './prisma-error.mapper';

const MEMBERSHIP_ENTITY = 'Membership';

@Injectable()
export class PrismaMembershipRepository implements MembershipRepository {
  constructor(private readonly _client: PrismaService) {}

  async create(
    membership: DomainMembership,
  ): Promise<Result<DomainMembership, RepositoryError>> {
    let record: PrismaMembership;

    try {
      record = await this._client.membership.create({
        data: {
          customerId: membership.customerId,
          planId: membership.planId,
          saleId: membership.saleId,
          startDate: membership.startDate,
          endDate: membership.endDate,
          status: DOMAIN_TO_PRISMA_STATUS[membership.status],
        },
      });
    } catch (error) {
      return this.failure(error, 'Error creando la membresía', {
        entity: MEMBERSHIP_ENTITY,
        operation: 'create',
      });
    }

    return this.toDomainResult(record, 'create');
  }

  async findAll(): Promise<Result<DomainMembership[], RepositoryError>> {
    let records: PrismaMembership[];

    try {
      records = await this._client.membership.findMany({
        orderBy: {
          startDate: 'desc',
        },
      });
    } catch (error) {
      return this.failure(error, 'Error obteniendo las membresías', {
        entity: MEMBERSHIP_ENTITY,
        operation: 'read',
      });
    }

    return this.toDomainListResult(records, 'read');
  }

  async findAllByMemberId(
    memberId: string,
  ): Promise<Result<DomainMembership[], RepositoryError>> {
    const idResult = this.validateId(memberId, 'read');
    if (idResult.isFailure()) {
      return Result.fail<DomainMembership[], RepositoryError>(
        idResult.getError(),
      );
    }

    let records: PrismaMembership[];

    try {
      records = await this._client.membership.findMany({
        where: {
          customerId: idResult.getValue(),
        },
        orderBy: {
          startDate: 'desc',
        },
      });
    } catch (error) {
      return this.failure(error, 'Error obteniendo las membresías', {
        entity: MEMBERSHIP_ENTITY,
        operation: 'read',
      });
    }

    return this.toDomainListResult(records, 'read');
  }

  async findByDate(
    date: Date,
  ): Promise<Result<DomainMembership | null, RepositoryError>> {
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
      return Result.fail<DomainMembership | null, RepositoryError>(
        RepositoryError.validation('La fecha de la membresía no es válida', {
          meta: {
            entity: MEMBERSHIP_ENTITY,
            field: 'date',
            operation: 'read',
          },
        }),
      );
    }

    let record: PrismaMembership | null;

    try {
      record = await this._client.membership.findFirst({
        where: {
          startDate: {
            lte: date,
          },
          endDate: {
            gt: date,
          },
        },
        orderBy: {
          startDate: 'desc',
        },
      });
    } catch (error) {
      return this.failure(error, 'Error obteniendo la membresía', {
        entity: MEMBERSHIP_ENTITY,
        operation: 'read',
      });
    }

    if (!record) {
      return Result.ok<DomainMembership | null, RepositoryError>(null);
    }

    return this.toDomainResult(record, 'read');
  }

  private validateId(
    id: unknown,
    operation: RepositoryOperation,
  ): Result<string, RepositoryError> {
    if (typeof id !== 'string' || id.trim().length === 0) {
      return Result.fail<string, RepositoryError>(
        RepositoryError.validation('El ID del cliente es obligatorio', {
          meta: { entity: MEMBERSHIP_ENTITY, field: 'customerId', operation },
        }),
      );
    }

    const normalized = id.trim().toLowerCase();

    if (!UUID_PATTERN.test(normalized)) {
      return Result.fail<string, RepositoryError>(
        RepositoryError.validation('El ID del cliente no es un UUID válido', {
          meta: { entity: MEMBERSHIP_ENTITY, field: 'customerId', operation },
        }),
      );
    }

    return Result.ok<string, RepositoryError>(normalized);
  }

  private toDomainListResult(
    records: PrismaMembership[],
    operation: RepositoryOperation,
  ): Result<DomainMembership[], RepositoryError> {
    const memberships: DomainMembership[] = [];

    for (const record of records) {
      const mapped = this.toDomainResult(record, operation);

      if (mapped.isFailure()) {
        return Result.fail<DomainMembership[], RepositoryError>(
          mapped.getError(),
        );
      }

      memberships.push(mapped.getValue());
    }

    return Result.ok(memberships);
  }

  private toDomainResult(
    record: PrismaMembership,
    operation: RepositoryOperation,
  ): Result<DomainMembership, RepositoryError> {
    try {
      return Result.ok(this.toDomain(record));
    } catch (error) {
      return Result.fail(
        RepositoryError.validation(
          'Los datos almacenados de la membresía no son válidos',
          {
            cause: error,
            meta: { entity: MEMBERSHIP_ENTITY, operation },
          },
        ),
      );
    }
  }

  private failure<T>(
    error: unknown,
    fallback: string,
    meta: RepositoryErrorMeta,
  ): Result<T, RepositoryError> {
    return Result.fail(mapPrismaError(error, fallback, meta));
  }

  private toDomain(membership: PrismaMembership): DomainMembership {
    return DomainMembership.fromPersistence({
      id: membership.id,
      customerId: membership.customerId,
      planId: membership.planId,
      saleId: membership.saleId,
      startDate: membership.startDate,
      endDate: membership.endDate,
      status: PRISMA_TO_DOMAIN_STATUS[membership.status],
      createdAt: membership.createdAt,
      updatedAt: membership.updatedAt,
    });
  }
}

const PRISMA_TO_DOMAIN_STATUS: Record<MembershipStatus, MembershipStatusEnum> =
  {
    [MembershipStatus.ACTIVE]: MembershipStatusEnum.ACTIVE,
    [MembershipStatus.EXPIRED]: MembershipStatusEnum.EXPIRED,
    [MembershipStatus.CANCELLED]: MembershipStatusEnum.CANCELLED,
  };

const DOMAIN_TO_PRISMA_STATUS: Record<MembershipStatusEnum, MembershipStatus> =
  {
    [MembershipStatusEnum.ACTIVE]: MembershipStatus.ACTIVE,
    [MembershipStatusEnum.EXPIRED]: MembershipStatus.EXPIRED,
    [MembershipStatusEnum.CANCELLED]: MembershipStatus.CANCELLED,
  };
