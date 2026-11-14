import { Injectable } from '@nestjs/common';
import {
  InventoryMovement as DomainInventoryMovement,
  InventoryMovementTypeEnum,
} from 'src/domain/entities/inventory-movement.entity';
import {
  RepositoryError,
  RepositoryErrorMeta,
  RepositoryOperation,
} from 'src/domain/errors/repository.error';
import {
  InventoryMovementFilters,
  InventoryMovementRepository,
} from 'src/domain/repositories/inventory-movement.repository';
import {
  InventoryMovementType,
  Prisma,
  InventoryMovement as PrismaInventoryMovement,
} from 'src/generated/prisma/client';
import { PrismaService } from 'src/prisma/prisma.service';
import { Result } from 'src/shared/result';
import { mapPrismaError } from './prisma-error.mapper';

const INVENTORY_MOVEMENT_ENTITY = 'InventoryMovement';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class PrismaInventoryMovementRepository implements InventoryMovementRepository {
  constructor(private readonly _prismaService: PrismaService) {}

  withTransaction(tx: Prisma.TransactionClient): InventoryMovementRepository {
    return new PrismaInventoryMovementRepository(
      tx as unknown as PrismaService,
    );
  }

  async create(
    movement: DomainInventoryMovement,
  ): Promise<Result<DomainInventoryMovement, RepositoryError>> {
    let record: PrismaInventoryMovement;

    try {
      record = await this._prismaService.inventoryMovement.create({
        data: {
          productId: movement.productId,
          userId: movement.userId,
          saleId: movement.saleId,
          quantity: movement.quantity,
          type: movement.type,
        },
      });
    } catch (error) {
      return this.failure<DomainInventoryMovement>(
        error,
        'Error creando el movimiento',
        {
          entity: INVENTORY_MOVEMENT_ENTITY,
          operation: 'create',
        },
      );
    }

    return this.toDomainResult(record, 'create');
  }

  async update(
    movement: DomainInventoryMovement,
  ): Promise<Result<DomainInventoryMovement, RepositoryError>> {
    const idResult = this.validateId(movement.id, 'update');
    if (idResult.isFailure()) {
      return Result.fail<DomainInventoryMovement, RepositoryError>(
        idResult.getError(),
      );
    }

    let record: PrismaInventoryMovement;

    try {
      record = await this._prismaService.inventoryMovement.update({
        where: {
          id: idResult.getValue(),
        },
        data: {
          productId: movement.productId,
          userId: movement.userId,
          quantity: movement.quantity,
          type: movement.type,
        },
      });
    } catch (error) {
      return this.failure<DomainInventoryMovement>(
        error,
        'Error actualizando el movimiento de inventario',
        {
          entity: INVENTORY_MOVEMENT_ENTITY,
          field: 'id',
          operation: 'update',
        },
      );
    }

    return this.toDomainResult(record, 'update');
  }

  async findAll(
    filters: InventoryMovementFilters = {},
  ): Promise<Result<DomainInventoryMovement[], RepositoryError>> {
    const where: Prisma.InventoryMovementWhereInput = {};

    if (filters.productId !== undefined) {
      const productIdResult = this.validateId(filters.productId, 'read');

      if (productIdResult.isFailure()) {
        return Result.fail<DomainInventoryMovement[], RepositoryError>(
          productIdResult.getError(),
        );
      }

      where.productId = productIdResult.getValue();
    }

    if (filters.type !== undefined) {
      where.type = filters.type;
    }

    if (filters.startDate !== undefined || filters.endDate !== undefined) {
      where.createdAt = {
        gte: filters.startDate,
        lte: filters.endDate,
      };
    }

    let records: PrismaInventoryMovement[];

    try {
      records = await this._prismaService.inventoryMovement.findMany({
        where,
        orderBy: {
          createdAt: 'desc',
        },
      });
    } catch (error) {
      return this.failure<DomainInventoryMovement[]>(
        error,
        'Error obteniendo los movimientos de inventario',
        {
          entity: INVENTORY_MOVEMENT_ENTITY,
          operation: 'read',
        },
      );
    }

    const products: DomainInventoryMovement[] = [];

    for (const record of records) {
      const mapped = this.toDomainResult(record, 'read');

      if (mapped.isFailure()) {
        return Result.fail<DomainInventoryMovement[], RepositoryError>(
          mapped.getError(),
        );
      }

      products.push(mapped.getValue());
    }

    return Result.ok(products);
  }

  async findById(
    id: string,
  ): Promise<Result<DomainInventoryMovement | null, RepositoryError>> {
    const idResult = this.validateId(id, 'read');
    if (idResult.isFailure()) {
      return Result.fail<DomainInventoryMovement | null, RepositoryError>(
        idResult.getError(),
      );
    }

    let record: PrismaInventoryMovement | null;

    try {
      record = await this._prismaService.inventoryMovement.findUnique({
        where: {
          id: idResult.getValue(),
        },
      });
    } catch (error) {
      return this.failure<DomainInventoryMovement | null>(
        error,
        'Error obteniendo el movimiento de inventario',
        {
          entity: INVENTORY_MOVEMENT_ENTITY,
          field: 'id',
          operation: 'read',
        },
      );
    }

    if (!record) {
      return Result.ok<DomainInventoryMovement | null, RepositoryError>(null);
    }

    return this.toDomainResult(record, 'read');
  }

  // ==========================================================================
  // Helpers
  // ==========================================================================

  /**
   * Valida el ID antes de tocar la base de datos.
   *
   * Evita un viaje innecesario y convierte un error de driver (`22P02`) en un
   * error de validación claro y consistente.
   */
  private validateId(
    id: unknown,
    operation: RepositoryOperation,
  ): Result<string, RepositoryError> {
    if (typeof id !== 'string' || id.trim().length === 0) {
      return Result.fail<string, RepositoryError>(
        RepositoryError.validation('El ID del producto es obligatorio', {
          meta: { entity: INVENTORY_MOVEMENT_ENTITY, field: 'id', operation },
        }),
      );
    }

    const normalized = id.trim().toLowerCase();

    if (!UUID_PATTERN.test(normalized)) {
      return Result.fail<string, RepositoryError>(
        RepositoryError.validation('El ID del producto no es un UUID válido', {
          meta: { entity: INVENTORY_MOVEMENT_ENTITY, field: 'id', operation },
        }),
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
    record: PrismaInventoryMovement,
    operation: RepositoryOperation,
  ): Result<DomainInventoryMovement, RepositoryError> {
    try {
      return Result.ok<DomainInventoryMovement, RepositoryError>(
        this.toDomain(record),
      );
    } catch (error) {
      return Result.fail<DomainInventoryMovement, RepositoryError>(
        RepositoryError.validation(
          'Los datos almacenados del producto no son válidos',
          {
            cause: error,
            meta: { entity: INVENTORY_MOVEMENT_ENTITY, operation },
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

  private toDomain(movement: PrismaInventoryMovement): DomainInventoryMovement {
    return DomainInventoryMovement.fromPersistence({
      id: movement.id,
      productId: movement.productId,
      quantity: movement.quantity,
      saleId: movement.saleId,
      type: this.mapTypeDomain(movement.type),
      userId: movement.userId,
      createdAt: movement.createdAt,
      updatedAt: movement.updatedAt,
    });
  }

  private mapTypeDomain(
    type: InventoryMovementType,
  ): InventoryMovementTypeEnum {
    return DOMAIN_TYPE_MAPPER[type];
  }
}

const DOMAIN_TYPE_MAPPER: Record<
  InventoryMovementType,
  InventoryMovementTypeEnum
> = {
  [InventoryMovementType.IN]: InventoryMovementTypeEnum.IN,
  [InventoryMovementType.SALE]: InventoryMovementTypeEnum.SALE,
  [InventoryMovementType.ADJUSTMENT]: InventoryMovementTypeEnum.ADJUSTMENT,
  [InventoryMovementType.CANCELLATION]: InventoryMovementTypeEnum.CANCELLATION,
};
