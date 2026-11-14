import { Injectable } from '@nestjs/common';
import { MembershipPlan as DomainMembershipPlan } from 'src/domain/entities/membership-plan.entity';
import {
  RepositoryError,
  RepositoryErrorMeta,
  RepositoryOperation,
} from 'src/domain/errors/repository.error';
import { MembershipPlanRepository } from 'src/domain/repositories/membership-plan.repository';
import {
  MembershipPlan as PrismaMembershipPlan,
  Prisma,
} from 'src/generated/prisma/client';
import { PrismaService } from 'src/prisma/prisma.service';
import { UUID_PATTERN } from 'src/shared/constants';
import { Result } from 'src/shared/result';
import { mapPrismaError } from './prisma-error.mapper';

const MEMBERSHIP_PLAN_ENTITY = 'MembershipPlan';

@Injectable()
export class PrismaMembershipPlanRepository implements MembershipPlanRepository {
  constructor(private readonly _client: PrismaService) {}

  withTransaction(tx: Prisma.TransactionClient): MembershipPlanRepository {
    return new PrismaMembershipPlanRepository(tx as unknown as PrismaService);
  }

  async create(
    plan: DomainMembershipPlan,
  ): Promise<Result<DomainMembershipPlan, RepositoryError>> {
    let record: PrismaMembershipPlan;

    try {
      record = await this._client.membershipPlan.create({
        data: {
          name: plan.name,
          durationDays: plan.durationDays,
          durationMonths: plan.durationMonths,
          price: plan.price,
        },
      });
    } catch (error) {
      return this.failure(error, 'Error creando el plan', {
        entity: MEMBERSHIP_PLAN_ENTITY,
        operation: 'create',
      });
    }

    return this.toDomainResult(record, 'create');
  }

  async update(
    plan: DomainMembershipPlan,
  ): Promise<Result<DomainMembershipPlan, RepositoryError>> {
    const idResult = this.validateId(plan.id, 'update');
    if (idResult.isFailure()) {
      return Result.fail(idResult.getError());
    }

    let record: PrismaMembershipPlan;

    try {
      record = await this._client.membershipPlan.update({
        where: {
          id: idResult.getValue(),
        },
        data: {
          name: plan.name,
          durationDays: plan.durationDays,
          durationMonths: plan.durationMonths,
          price: plan.price,
          isActive: plan.isActive,
        },
      });
    } catch (error) {
      return this.failure(error, 'Error actualizando el plan', {
        entity: MEMBERSHIP_PLAN_ENTITY,
        field: 'id',
        operation: 'update',
      });
    }

    return this.toDomainResult(record, 'update');
  }

  async findAll(): Promise<Result<DomainMembershipPlan[], RepositoryError>> {
    let records: PrismaMembershipPlan[];

    try {
      records = await this._client.membershipPlan.findMany({
        where: {
          isActive: true,
        },
      });
    } catch (error) {
      return this.failure(error, 'Error obteniendo los planes', {
        entity: MEMBERSHIP_PLAN_ENTITY,
        operation: 'read',
      });
    }

    const plans: DomainMembershipPlan[] = [];

    for (const record of records) {
      const mapped = this.toDomainResult(record, 'read');

      if (mapped.isFailure()) {
        return Result.fail(mapped.getError());
      }

      plans.push(mapped.getValue());
    }

    return Result.ok(plans);
  }

  async findById(
    planId: string,
  ): Promise<Result<DomainMembershipPlan, RepositoryError>> {
    const idResult = this.validateId(planId, 'read');
    if (idResult.isFailure()) {
      return Result.fail(idResult.getError());
    }

    let record: PrismaMembershipPlan | null;

    try {
      record = await this._client.membershipPlan.findUnique({
        where: {
          id: planId,
        },
      });
    } catch (error) {
      return this.failure(error, 'Error obteniendo el plan', {
        entity: MEMBERSHIP_PLAN_ENTITY,
        field: 'id',
        operation: 'read',
      });
    }

    if (!record) {
      return Result.ok(null);
    }

    return this.toDomainResult(record, 'read');
  }

  private validateId(
    id: unknown,
    operation: RepositoryOperation,
  ): Result<string, RepositoryError> {
    if (typeof id !== 'string' || id.trim().length === 0) {
      return Result.fail(
        RepositoryError.validation('El ID del plan es obligatorio', {
          meta: { entity: MEMBERSHIP_PLAN_ENTITY, field: 'id', operation },
        }),
      );
    }

    const normalized = id.trim().toLowerCase();

    if (!UUID_PATTERN.test(normalized)) {
      return Result.fail(
        RepositoryError.validation('El ID del plan no es un UUID válido', {
          meta: { entity: MEMBERSHIP_PLAN_ENTITY, field: 'id', operation },
        }),
      );
    }

    return Result.ok<string, RepositoryError>(normalized);
  }

  private toDomainResult(
    record: PrismaMembershipPlan,
    operation: RepositoryOperation,
  ): Result<DomainMembershipPlan, RepositoryError> {
    try {
      return Result.ok(this.toDomain(record));
    } catch (error) {
      return Result.fail(
        RepositoryError.validation(
          'Los datos almacenados del plan no son válidos',
          {
            cause: error,
            meta: { entity: MEMBERSHIP_PLAN_ENTITY, operation },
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

  private toDomain(plan: PrismaMembershipPlan): DomainMembershipPlan {
    return DomainMembershipPlan.fromPersistence({
      id: plan.id,
      name: plan.name,
      durationDays: plan.durationDays,
      durationMonths: plan.durationMonths,
      price: Number(plan.price),
      isActive: plan.isActive,
      createdAt: plan.createdAt,
      updatedAt: plan.updatedAt,
    });
  }
}
