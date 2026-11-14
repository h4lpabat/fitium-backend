import { Injectable } from '@nestjs/common';
import { Category as DomainCategory } from 'src/domain/entities/category.entity';
import {
  RepositoryError,
  RepositoryErrorMeta,
  RepositoryOperation,
} from 'src/domain/errors/repository.error';
import { CategoryRepository } from 'src/domain/repositories/category.repository';
import {
  Prisma,
  Category as PrismaCategory,
} from 'src/generated/prisma/client';
import { PrismaService } from 'src/prisma/prisma.service';
import { UUID_PATTERN } from 'src/shared/constants';
import { Result } from 'src/shared/result';
import { mapPrismaError } from './prisma-error.mapper';

const CATEGORY_ENTITY = 'Category';

@Injectable()
export class PrismaCategoryRepository implements CategoryRepository {
  constructor(private readonly _prismaService: PrismaService) {}

  async create(
    user: DomainCategory,
  ): Promise<Result<DomainCategory, RepositoryError>> {
    let record: PrismaCategory;

    try {
      record = await this._prismaService.category.create({
        data: {
          name: user.name,
        },
      });
    } catch (error) {
      return this.failure(error, 'Error creando la categoria', {
        entity: CATEGORY_ENTITY,
        operation: 'create',
      });
    }

    return this.toDomainResult(record, 'create');
  }

  async update(
    user: DomainCategory,
  ): Promise<Result<DomainCategory, RepositoryError>> {
    const idResult = this.validateId(user.id, 'update');
    if (idResult.isFailure()) {
      return Result.fail(idResult.getError());
    }

    let record: PrismaCategory;

    try {
      record = await this._prismaService.category.update({
        where: {
          id: idResult.getValue(),
        },
        data: {
          name: user.name,
          isActive: user.isActive,
        },
      });
    } catch (error) {
      return this.failure(error, 'Error actualizando la categoria', {
        entity: CATEGORY_ENTITY,
        field: 'id',
        operation: 'update',
      });
    }

    return this.toDomainResult(record, 'update');
  }

  async findAll(): Promise<Result<DomainCategory[], RepositoryError>> {
    let records: PrismaCategory[];

    try {
      records = await this._prismaService.category.findMany();
    } catch (error) {
      return this.failure(error, 'Error obteniendo las categorias', {
        entity: CATEGORY_ENTITY,
        operation: 'read',
      });
    }

    const categories: DomainCategory[] = [];

    for (const record of records) {
      const mapped = this.toDomainResult(record, 'read');

      if (mapped.isFailure()) {
        return Result.fail(mapped.getError());
      }

      categories.push(mapped.getValue());
    }

    return Result.ok(categories);
  }

  async findById(
    categoryId: string,
  ): Promise<Result<DomainCategory | null, RepositoryError>> {
    const idResult = this.validateId(categoryId, 'read');
    if (idResult.isFailure()) {
      return Result.fail(idResult.getError());
    }

    let record: PrismaCategory | null;

    try {
      record = await this._prismaService.category.findUnique({
        where: {
          id: categoryId,
        },
      });
    } catch (error) {
      return this.failure(error, 'Error obteniendo la categoria', {
        entity: CATEGORY_ENTITY,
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
        RepositoryError.validation('El ID de la categoria es obligatorio', {
          meta: { entity: CATEGORY_ENTITY, field: 'id', operation },
        }),
      );
    }

    const normalized = id.trim().toLowerCase();

    if (!UUID_PATTERN.test(normalized)) {
      return Result.fail(
        RepositoryError.validation(
          'El ID de la categoria no es un UUID válido',
          {
            meta: { entity: CATEGORY_ENTITY, field: 'id', operation },
          },
        ),
      );
    }

    return Result.ok<string, RepositoryError>(normalized);
  }

  /**
   * Separa los errores de persistencia de los de mapeo.
   *
   * Si `fromPersistence` llegara a lanzar (por ejemplo, tras endurecer sus
   * validaciones), no se debe reportar como un fallo de conexión.
   */
  private toDomainResult(
    record: PrismaCategory,
    operation: RepositoryOperation,
  ): Result<DomainCategory, RepositoryError> {
    try {
      return Result.ok(this.toDomain(record));
    } catch (error) {
      return Result.fail(
        RepositoryError.validation(
          'Los datos almacenados del producto no son válidos',
          {
            cause: error,
            meta: { entity: CATEGORY_ENTITY, operation },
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

  private toDomain(category: PrismaCategory): DomainCategory {
    return DomainCategory.fromPersistence({
      id: category.id,
      name: category.name,
      isActive: category.isActive,
      createdAt: category.createdAt,
      updatedAt: category.updatedAt,
    });
  }
}
