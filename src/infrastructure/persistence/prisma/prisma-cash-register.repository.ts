import { Injectable } from '@nestjs/common';
import {
  CashRegisterStatusEnum,
  CashRegister as DomainCashRegister,
} from 'src/domain/entities/cash-register.entity';
import {
  RepositoryError,
  RepositoryErrorMeta,
  RepositoryOperation,
} from 'src/domain/errors/repository.error';
import { CashRegisterRepository } from 'src/domain/repositories/cash-register.repository';
import {
  CashRegisterStatus,
  CashRegister as PrismaCashRegister,
} from 'src/generated/prisma/client';
import { PrismaService } from 'src/prisma/prisma.service';
import { Result } from 'src/shared/result';
import { mapPrismaError } from './prisma-error.mapper';
import { UUID_PATTERN } from 'src/shared/constants';

const CASH_REGISTER_ENTITY = 'CASH_REGISTER';

@Injectable()
export class PrismaCashRegisterRepository implements CashRegisterRepository {
  constructor(private readonly _prismaService: PrismaService) {}

  async create(
    cashRegister: DomainCashRegister,
  ): Promise<Result<DomainCashRegister, RepositoryError>> {
    let record: PrismaCashRegister;

    try {
      record = await this._prismaService.cashRegister.create({
        data: {
          openedById: cashRegister.openedById,
          initialAmount: cashRegister.initialAmount,
        },
      });
    } catch (error) {
      return this.failure<DomainCashRegister>(
        error,
        'Error abriendo las caja',
        {
          entity: CASH_REGISTER_ENTITY,
          operation: 'create',
        },
      );
    }

    return this.toDomainResult(record, 'create');
  }

  async findAll(): Promise<Result<DomainCashRegister[], RepositoryError>> {
    let records: PrismaCashRegister[];

    try {
      records = await this._prismaService.cashRegister.findMany({
        orderBy: {
          openedAt: 'desc',
        },
      });
    } catch (error) {
      return this.failure(error, 'Error obteniendo las cajas', {
        entity: CASH_REGISTER_ENTITY,
        operation: 'read',
      });
    }

    const cashs: DomainCashRegister[] = [];

    for (const record of records) {
      const mapped = this.toDomainResult(record, 'read');

      if (mapped.isFailure()) {
        return Result.fail<DomainCashRegister[], RepositoryError>(
          mapped.getError(),
        );
      }

      cashs.push(mapped.getValue());
    }

    return Result.ok(cashs);
  }

  async findById(
    cashRegisterId: string,
  ): Promise<Result<DomainCashRegister | null, RepositoryError>> {
    const idResult = this.validateId(cashRegisterId, 'read');
    if (idResult.isFailure()) {
      return Result.fail(idResult.getError());
    }

    let record: PrismaCashRegister;

    try {
      record = await this._prismaService.cashRegister.findUnique({
        where: {
          id: idResult.getValue(),
        },
      });
    } catch (error) {
      return this.failure(error, 'Error obteniendo la caja', {
        entity: CASH_REGISTER_ENTITY,
        field: 'id',
        operation: 'read',
      });
    }

    if (!record) {
      return Result.ok(null);
    }

    return this.toDomainResult(record, 'read');
  }

  async findOpen(): Promise<
    Result<DomainCashRegister | null, RepositoryError>
  > {
    let record: PrismaCashRegister;

    try {
      record = await this._prismaService.cashRegister.findFirst({
        where: {
          status: CashRegisterStatus.OPEN,
        },
        orderBy: {
          openedAt: 'asc',
        },
      });
    } catch (error) {
      return this.failure(error, 'Error obteniendo la caja', {
        entity: CASH_REGISTER_ENTITY,
        field: 'id',
        operation: 'read',
      });
    }

    if (!record) {
      return Result.ok(null);
    }

    return this.toDomainResult(record, 'read');
  }

  async update(
    cashRegister: DomainCashRegister,
  ): Promise<Result<DomainCashRegister, RepositoryError>> {
    const idResult = this.validateId(cashRegister.id, 'update');
    if (idResult.isFailure()) {
      return Result.fail(idResult.getError());
    }

    let record: PrismaCashRegister;

    try {
      record = await this._prismaService.cashRegister.update({
        where: {
          id: idResult.getValue(),
        },
        data: {
          closedById: cashRegister.closedById,
          closedAt: cashRegister.closedAt,
          expectedAmount: cashRegister.expectedAmount,
          countedAmount: cashRegister.countedAmount,
        },
      });
    } catch (error) {
      return this.failure(error, 'Error actualizando la caja', {
        entity: CASH_REGISTER_ENTITY,
        field: 'id',
        operation: 'update',
      });
    }

    return this.toDomainResult(record, 'update');
  }

  async close(
    cashRegister: DomainCashRegister,
  ): Promise<Result<DomainCashRegister, RepositoryError>> {
    try {
      const id = cashRegister.id;

      if (!id) {
        return Result.fail(new RepositoryError('La caja no está persistida'));
      }

      const cash = await this._prismaService.cashRegister.update({
        where: {
          id,
          status: CashRegisterStatus.OPEN,
        },
        data: {
          closedById: cashRegister.closedById,
          closedAt: new Date(),
          expectedAmount: cashRegister.expectedAmount,
          countedAmount: cashRegister.countedAmount,
          status: CashRegisterStatus.CLOSED,
        },
      });

      return Result.ok(this.toDomain(cash));
    } catch (error) {
      console.error(error);
      return Result.fail(
        new RepositoryError('Error. Ocurrio un problema cerrando caja'),
      );
    }
  }

  private validateId(
    id: unknown,
    operation: RepositoryOperation,
  ): Result<string, RepositoryError> {
    if (typeof id !== 'string' || id.trim().length === 0) {
      return Result.fail<string, RepositoryError>(
        RepositoryError.validation('El ID de la cajas es obligatorio', {
          meta: { entity: CASH_REGISTER_ENTITY, field: 'id', operation },
        }),
      );
    }

    const normalized = id.trim().toLowerCase();

    if (!UUID_PATTERN.test(normalized)) {
      return Result.fail<string, RepositoryError>(
        RepositoryError.validation('El ID de la caja no es un UUID válido', {
          meta: { entity: CASH_REGISTER_ENTITY, field: 'id', operation },
        }),
      );
    }

    return Result.ok<string, RepositoryError>(normalized);
  }

  private toDomainResult(
    record: PrismaCashRegister,
    operation: RepositoryOperation,
  ): Result<DomainCashRegister, RepositoryError> {
    try {
      return Result.ok<DomainCashRegister, RepositoryError>(
        this.toDomain(record),
      );
    } catch (error) {
      return Result.fail<DomainCashRegister, RepositoryError>(
        RepositoryError.validation(
          'Los datos almacenados del producto no son válidos',
          {
            cause: error,
            meta: { entity: CASH_REGISTER_ENTITY, operation },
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
    return Result.fail<T, RepositoryError>(
      mapPrismaError(error, fallback, meta),
    );
  }

  private toDomain(cashRegister: PrismaCashRegister): DomainCashRegister {
    return DomainCashRegister.fromPersistence({
      id: cashRegister.id,
      openedById: cashRegister.openedById,
      closedById: cashRegister.closedById,
      openedAt: cashRegister.openedAt,
      closedAt: cashRegister.closedAt,
      initialAmount: Number(cashRegister.initialAmount),
      expectedAmount:
        cashRegister.expectedAmount === null
          ? null
          : Number(cashRegister.expectedAmount),
      countedAmount:
        cashRegister.countedAmount === null
          ? null
          : Number(cashRegister.countedAmount),
      status: this.mapStatusDomain(cashRegister.status),
      createdAt: cashRegister.createdAt,
      updatedAt: cashRegister.updatedAt,
    });
  }

  private mapStatusDomain(status: CashRegisterStatus): CashRegisterStatusEnum {
    return DOMAIN_STATUS_MAPPER[status];
  }
}

const DOMAIN_STATUS_MAPPER: Record<CashRegisterStatus, CashRegisterStatusEnum> =
  {
    [CashRegisterStatus.OPEN]: CashRegisterStatusEnum.OPEN,
    [CashRegisterStatus.CLOSED]: CashRegisterStatusEnum.CLOSED,
  };
