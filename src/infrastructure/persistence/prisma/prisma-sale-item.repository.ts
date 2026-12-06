import { Injectable } from '@nestjs/common';
import { SaleItem } from 'src/domain/entities/sale-item.entity';
import {
  RepositoryError,
  RepositoryErrorMeta,
  RepositoryOperation,
} from 'src/domain/errors/repository.error';
import { SaleItemRepository } from 'src/domain/repositories/sale-item.repository';
import { Prisma, SaleDetail } from 'src/generated/prisma/client';
import { PrismaService } from 'src/prisma/prisma.service';
import { UUID_PATTERN } from 'src/shared/constants';
import { Result } from 'src/shared/result';
import { mapPrismaError } from './prisma-error.mapper';

/**
 * En la base de datos la entidad se llama `SaleDetail` (tabla `sale_details`);
 * en dominio y aplicación, `SaleItem`. El nombre del modelo no se cambia para
 * no forzar una migración.
 */
const SALE_ITEM_ENTITY = 'SaleItem';

type IdField = 'id' | 'saleId';

const ID_LABEL: Record<IdField, string> = {
  id: 'El ID de la línea de venta',
  saleId: 'El ID de la venta',
};

/**
 * Repositorio de solo lectura: las líneas se escriben en
 * `PrismaSaleRepository.register` (create anidado con la venta).
 */
@Injectable()
export class PrismaSaleItemRepository implements SaleItemRepository {
  constructor(private readonly _prismaService: PrismaService) {}

  withTransaction(tx: Prisma.TransactionClient): SaleItemRepository {
    return new PrismaSaleItemRepository(tx as unknown as PrismaService);
  }

  async findById(
    id: string,
  ): Promise<Result<SaleItem | null, RepositoryError>> {
    const idResult = this.validateId(id, 'id');
    if (idResult.isFailure()) {
      return Result.fail<SaleItem | null, RepositoryError>(idResult.getError());
    }

    let record: SaleDetail | null;

    try {
      record = await this._prismaService.saleDetail.findUnique({
        where: { id: idResult.getValue() },
      });
    } catch (error) {
      return this.failure<SaleItem | null>(
        error,
        'Error obteniendo la línea de venta',
        { entity: SALE_ITEM_ENTITY, field: 'id', operation: 'read' },
      );
    }

    if (!record) {
      return Result.ok<SaleItem | null, RepositoryError>(null);
    }

    return this.toDomainResult(record);
  }

  async findBySaleId(
    saleId: string,
  ): Promise<Result<SaleItem[], RepositoryError>> {
    const saleIdResult = this.validateId(saleId, 'saleId');
    if (saleIdResult.isFailure()) {
      return Result.fail<SaleItem[], RepositoryError>(saleIdResult.getError());
    }

    let records: SaleDetail[];

    try {
      records = await this._prismaService.saleDetail.findMany({
        where: { saleId: saleIdResult.getValue() },
        // Las líneas de una venta se crean en la misma sentencia y suelen
        // compartir `createdAt`; `id` desempata para que el orden sea estable.
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
    } catch (error) {
      return this.failure<SaleItem[]>(
        error,
        'Error obteniendo las líneas de la venta',
        { entity: SALE_ITEM_ENTITY, field: 'saleId', operation: 'read' },
      );
    }

    const items: SaleItem[] = [];

    for (const record of records) {
      const mapped = this.toDomainResult(record);
      if (mapped.isFailure()) {
        return Result.fail<SaleItem[], RepositoryError>(mapped.getError());
      }
      items.push(mapped.getValue());
    }

    return Result.ok(items);
  }

  // ==========================================================================
  // Helpers
  // ==========================================================================

  /**
   * Valida el ID antes de tocar la base de datos. Evita un viaje innecesario
   * y convierte un error de driver (`22P02`) en un error de validación claro;
   * dentro de una transacción de PostgreSQL ese error además la abortaría.
   */
  private validateId(
    id: unknown,
    field: IdField,
  ): Result<string, RepositoryError> {
    if (typeof id !== 'string' || id.trim().length === 0) {
      return Result.fail<string, RepositoryError>(
        RepositoryError.validation(`${ID_LABEL[field]} es obligatorio`, {
          meta: { entity: SALE_ITEM_ENTITY, field, operation: 'read' },
        }),
      );
    }

    const normalized = id.trim().toLowerCase();

    if (!UUID_PATTERN.test(normalized)) {
      return Result.fail<string, RepositoryError>(
        RepositoryError.validation(`${ID_LABEL[field]} no es un UUID válido`, {
          meta: { entity: SALE_ITEM_ENTITY, field, operation: 'read' },
        }),
      );
    }

    return Result.ok<string, RepositoryError>(normalized);
  }

  /**
   * Un registro que no cumple las invariantes de `SaleItem` (subtotal
   * incoherente, producto y plan a la vez...) es un dato corrupto: se reporta
   * como error interno, no como fallo de conexión ni de validación del
   * cliente.
   */
  private toDomainResult(
    record: SaleDetail,
    operation: RepositoryOperation = 'read',
  ): Result<SaleItem, RepositoryError> {
    let mapped: Result<SaleItem, unknown>;

    try {
      mapped = SaleItem.fromPersistence({
        id: record.id,
        saleId: record.saleId,
        productId: record.productId,
        planId: record.planId,
        description: record.description,
        quantity: Number(record.quantity),
        unitPrice: Number(record.unitPrice),
        subtotal: Number(record.subtotal),
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
      });
    } catch (error) {
      mapped = Result.fail<SaleItem, unknown>(error);
    }

    if (mapped.isFailure()) {
      return Result.fail<SaleItem, RepositoryError>(
        RepositoryError.unknown(
          'Los datos almacenados de la línea de venta no son válidos',
          {
            cause: mapped.getError(),
            meta: { entity: SALE_ITEM_ENTITY, operation },
          },
        ),
      );
    }

    return Result.ok<SaleItem, RepositoryError>(mapped.getValue());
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
}
