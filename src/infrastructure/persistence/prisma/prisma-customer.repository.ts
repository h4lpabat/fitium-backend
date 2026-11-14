import { Injectable } from '@nestjs/common';
import { Customer as DomainCustomer } from 'src/domain/entities/customer.entity';
import {
  RepositoryError,
  RepositoryErrorMeta,
  RepositoryOperation,
} from 'src/domain/errors/repository.error';
import { CustomerRepository } from 'src/domain/repositories/customer.repository';
import {
  Customer as PrismaCustomer,
  Prisma,
} from 'src/generated/prisma/client';
import { PrismaService } from 'src/prisma/prisma.service';
import { UUID_PATTERN } from 'src/shared/constants';
import { Result } from 'src/shared/result';
import { mapPrismaError } from './prisma-error.mapper';

const CUSTOMER_ENTITY = 'Customer';

@Injectable()
export class PrismaCustomerRepository implements CustomerRepository {
  constructor(private readonly _client: PrismaService) {}

  withTransaction(tx: Prisma.TransactionClient): CustomerRepository {
    return new PrismaCustomerRepository(tx as unknown as PrismaService);
  }

  async create(
    customer: DomainCustomer,
  ): Promise<Result<DomainCustomer, RepositoryError>> {
    let record: PrismaCustomer;

    try {
      record = await this._client.customer.create({
        data: {
          firstName: customer.firstName,
          lastName: customer.lastName,
          email: customer.email,
          phone: customer.phone,
        },
      });
    } catch (error) {
      return this.failure(error, 'Error creando el cliente', {
        entity: CUSTOMER_ENTITY,
        operation: 'create',
      });
    }

    return this.toDomainResult(record, 'create');
  }

  async update(
    customer: DomainCustomer,
  ): Promise<Result<DomainCustomer, RepositoryError>> {
    const idResult = this.validateId(customer.id, 'update');
    if (idResult.isFailure()) {
      return Result.fail(idResult.getError());
    }

    let record: PrismaCustomer;

    try {
      record = await this._client.customer.update({
        where: {
          id: idResult.getValue(),
        },
        data: {
          firstName: customer.firstName,
          lastName: customer.lastName,
          email: customer.email,
          phone: customer.phone,
        },
      });
    } catch (error) {
      return this.failure(error, 'Error actualizando el cliente', {
        entity: CUSTOMER_ENTITY,
        field: 'id',
        operation: 'update',
      });
    }

    return this.toDomainResult(record, 'update');
  }

  async updateStatus(
    customer: DomainCustomer,
  ): Promise<Result<DomainCustomer, RepositoryError>> {
    const idResult = this.validateId(customer.id, 'update');
    if (idResult.isFailure()) {
      return Result.fail(idResult.getError());
    }

    let record: PrismaCustomer;

    try {
      record = await this._client.customer.update({
        where: {
          id: idResult.getValue(),
        },
        data: {
          isActive: customer.isActive,
        },
      });
    } catch (error) {
      console.error(error);
      return this.failure(error, 'Error actualizando el cliente', {
        entity: CUSTOMER_ENTITY,
        field: 'isActive',
        operation: 'update',
      });
    }

    return this.toDomainResult(record, 'update');
  }

  async findAll(): Promise<Result<DomainCustomer[], RepositoryError>> {
    let records: PrismaCustomer[];

    try {
      records = await this._client.customer.findMany({
        where: {
          isActive: true,
        },
      });
    } catch (error) {
      return this.failure(error, 'Error obteniendo los clientes', {
        entity: CUSTOMER_ENTITY,
        operation: 'read',
      });
    }

    const customers: DomainCustomer[] = [];

    for (const record of records) {
      const mapped = this.toDomainResult(record, 'read');

      if (mapped.isFailure()) {
        return Result.fail(mapped.getError());
      }

      customers.push(mapped.getValue());
    }

    return Result.ok(customers);
  }

  async findById(
    customerId: string,
  ): Promise<Result<DomainCustomer | null, RepositoryError>> {
    const idResult = this.validateId(customerId, 'read');
    if (idResult.isFailure()) {
      return Result.fail(idResult.getError());
    }

    let record: PrismaCustomer | null;

    try {
      record = await this._client.customer.findUnique({
        where: {
          id: customerId,
        },
      });
    } catch (error) {
      return this.failure(error, 'Error obteniendo el cliente', {
        entity: CUSTOMER_ENTITY,
        field: 'id',
        operation: 'read',
      });
    }

    if (!record) {
      return Result.ok(null);
    }

    return this.toDomainResult(record, 'read');
  }

  async findByEmail(
    email: string,
  ): Promise<Result<DomainCustomer | null, RepositoryError>> {
    let record: PrismaCustomer | null;

    try {
      record = await this._client.customer.findFirst({
        where: {
          email,
        },
      });
    } catch (error) {
      return this.failure(error, 'Error obteniendo el cliente', {
        entity: CUSTOMER_ENTITY,
        field: 'email',
        operation: 'read',
      });
    }

    if (!record) {
      return Result.ok(null);
    }

    return this.toDomainResult(record, 'read');
  }

  async findByPhone(
    phone: string,
  ): Promise<Result<DomainCustomer | null, RepositoryError>> {
    let record: PrismaCustomer | null;

    try {
      record = await this._client.customer.findFirst({
        where: {
          phone,
        },
      });
    } catch (error) {
      return this.failure(error, 'Error obteniendo el cliente', {
        entity: CUSTOMER_ENTITY,
        field: 'email',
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
        RepositoryError.validation('El ID del cliente es obligatorio', {
          meta: { entity: CUSTOMER_ENTITY, field: 'id', operation },
        }),
      );
    }

    const normalized = id.trim().toLowerCase();

    if (!UUID_PATTERN.test(normalized)) {
      return Result.fail(
        RepositoryError.validation('El ID del cliente no es un UUID válido', {
          meta: { entity: CUSTOMER_ENTITY, field: 'id', operation },
        }),
      );
    }

    return Result.ok<string, RepositoryError>(normalized);
  }

  private toDomainResult(
    record: PrismaCustomer,
    operation: RepositoryOperation,
  ): Result<DomainCustomer, RepositoryError> {
    try {
      return Result.ok(this.toDomain(record));
    } catch (error) {
      return Result.fail(
        RepositoryError.validation(
          'Los datos almacenados del producto no son válidos',
          {
            cause: error,
            meta: { entity: CUSTOMER_ENTITY, operation },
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

  private toDomain(customer: PrismaCustomer): DomainCustomer {
    return DomainCustomer.fromPersistence({
      id: customer.id,
      firstName: customer.firstName,
      lastName: customer.lastName,
      phone: customer.phone,
      email: customer.email,
      isActive: customer.isActive,
      createdAt: customer.createdAt,
      updatedAt: customer.updatedAt,
    });
  }
}
