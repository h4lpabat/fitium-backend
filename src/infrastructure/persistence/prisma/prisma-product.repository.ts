import { Injectable } from '@nestjs/common';
import { Product as DomainProduct } from 'src/domain/entities/product.entity';
import {
  RepositoryError,
  RepositoryErrorMeta,
  RepositoryOperation,
} from 'src/domain/errors/repository.error';
import { ProductRepository } from 'src/domain/repositories/product.repository';
import { Prisma, Product as PrismaProduct } from 'src/generated/prisma/client';
import { PrismaService } from 'src/prisma/prisma.service';
import { Result } from 'src/shared/result';
import { mapPrismaError } from './prisma-error.mapper';
import { PRODUCT_ENTITY, UUID_PATTERN } from 'src/shared/constants';

@Injectable()
export class PrismaProductRepository implements ProductRepository {
  constructor(private readonly _prismaService: PrismaService) {}

  withTransaction(tx: Prisma.TransactionClient): ProductRepository {
    return new PrismaProductRepository(tx as unknown as PrismaService);
  }

  async create(
    product: DomainProduct,
  ): Promise<Result<DomainProduct, RepositoryError>> {
    let record: PrismaProduct;

    try {
      record = await this._prismaService.product.create({
        data: {
          name: product.name,
          price: product.price,
          categoryId: product.categoryId,
          stock: product.stock,
        },
      });
    } catch (error) {
      return this.failure(error, 'Error creando el producto', {
        entity: PRODUCT_ENTITY,
        operation: 'create',
      });
    }

    return this.toDomainResult(record, 'create');
  }

  async update(
    product: DomainProduct,
  ): Promise<Result<DomainProduct, RepositoryError>> {
    const idResult = this.validateId(product.id, 'update');
    if (idResult.isFailure()) {
      return Result.fail(idResult.getError());
    }

    let record: PrismaProduct;

    try {
      record = await this._prismaService.product.update({
        where: {
          id: idResult.getValue(),
        },
        data: {
          name: product.name,
          price: product.price,
          categoryId: product.categoryId,
          // `stock` se omite a propósito: solo cambia vía increaseStock /
          // decreaseStock para no pisar escrituras concurrentes (lost update).
        },
      });
    } catch (error) {
      return this.failure(error, 'Error actualizando el producto', {
        entity: PRODUCT_ENTITY,
        field: 'id',
        operation: 'update',
      });
    }

    return this.toDomainResult(record, 'update');
  }

  async changeStatus(
    product: DomainProduct,
  ): Promise<Result<DomainProduct, RepositoryError>> {
    const idResult = this.validateId(product.id, 'update');
    if (idResult.isFailure()) {
      return Result.fail(idResult.getError());
    }

    let record: PrismaProduct;

    try {
      record = await this._prismaService.product.update({
        where: {
          id: idResult.getValue(),
        },
        data: {
          isActive: product.isActive,
        },
      });
    } catch (error) {
      return this.failure(error, 'Error cambiando el estado del producto', {
        entity: PRODUCT_ENTITY,
        field: 'isActive',
        operation: 'update',
      });
    }

    return this.toDomainResult(record, 'update');
  }

  async findAll(): Promise<Result<DomainProduct[], RepositoryError>> {
    let records: PrismaProduct[];

    try {
      records = await this._prismaService.product.findMany();
    } catch (error) {
      return this.failure(error, 'Error obteniendo los productos', {
        entity: PRODUCT_ENTITY,
        operation: 'read',
      });
    }

    const products: DomainProduct[] = [];

    for (const record of records) {
      const mapped = this.toDomainResult(record, 'read');

      if (mapped.isFailure()) {
        return Result.fail(mapped.getError());
      }

      products.push(mapped.getValue());
    }

    return Result.ok(products);
  }

  async findById(
    id: string,
  ): Promise<Result<DomainProduct | null, RepositoryError>> {
    const idResult = this.validateId(id, 'read');
    if (idResult.isFailure()) {
      return Result.fail(idResult.getError());
    }

    let record: PrismaProduct | null;

    try {
      record = await this._prismaService.product.findUnique({
        where: {
          id: idResult.getValue(),
        },
      });
    } catch (error) {
      return this.failure(error, 'Error obteniendo el producto', {
        entity: PRODUCT_ENTITY,
        field: 'id',
        operation: 'read',
      });
    }

    if (!record) {
      return Result.ok(null);
    }

    return this.toDomainResult(record, 'read');
  }

  async findByIdForUpdate(
    id: string,
  ): Promise<Result<DomainProduct | null, RepositoryError>> {
    // Validar antes de consultar: en PostgreSQL una sentencia fallida aborta
    // la transacción entera, y un id mal formado daría 22P02.
    const idResult = this.validateId(id, 'read');
    if (idResult.isFailure()) {
      return Result.fail(idResult.getError());
    }

    let rows: PrismaProduct[];

    try {
      // FOR NO KEY UPDATE (no FOR UPDATE): es el mismo modo que toma el
      // UPDATE de stock (columna no clave), así que serializa con ventas,
      // entradas y otros ajustes del producto, pero NO choca con el FOR KEY
      // SHARE de las FK al insertar movimientos o detalles de venta de este
      // producto en otras transacciones. En READ COMMITTED, si la fila estaba
      // bloqueada, la lectura espera y devuelve la versión ya confirmada.
      rows = await this._prismaService.$queryRaw<PrismaProduct[]>`
        SELECT "id",
               "category_id" AS "categoryId",
               "name",
               "price",
               "stock",
               "is_active" AS "isActive",
               "created_at" AS "createdAt",
               "updated_at" AS "updatedAt"
        FROM "products"
        WHERE "id" = ${idResult.getValue()}::uuid
        FOR NO KEY UPDATE`;
    } catch (error) {
      return this.failure(error, 'Error bloqueando el producto', {
        entity: PRODUCT_ENTITY,
        field: 'id',
        operation: 'read',
      });
    }

    if (!Array.isArray(rows) || rows.length === 0) {
      return Result.ok(null);
    }

    return this.toDomainResult(rows[0], 'read');
  }

  async increaseStock(
    productId: string,
    quantity: number,
  ): Promise<Result<void, RepositoryError>> {
    const idResult = this.validateId(productId, 'update');
    if (idResult.isFailure()) {
      return Result.fail(idResult.getError());
    }

    const quantityResult = this.validateStockQuantity(quantity);
    if (quantityResult.isFailure()) {
      return Result.fail(quantityResult.getError());
    }

    try {
      // UPDATE atómico: la suma la hace PostgreSQL sobre el valor actual de
      // la fila, no sobre un valor leído previamente en la aplicación.
      await this._prismaService.product.update({
        where: { id: idResult.getValue() },
        data: { stock: { increment: quantityResult.getValue() } },
      });
    } catch (error) {
      // P2025 (registro inexistente) se traduce a NOT_FOUND.
      return this.failure(error, 'Error aumentando el stock del producto', {
        entity: PRODUCT_ENTITY,
        field: 'stock',
        operation: 'update',
      });
    }

    return Result.ok<void, RepositoryError>(undefined);
  }

  async decreaseStock(
    productId: string,
    quantity: number,
  ): Promise<Result<void, RepositoryError>> {
    const idResult = this.validateId(productId, 'update');
    if (idResult.isFailure()) {
      return Result.fail(idResult.getError());
    }

    const quantityResult = this.validateStockQuantity(quantity);
    if (quantityResult.isFailure()) {
      return Result.fail(quantityResult.getError());
    }

    const amount = quantityResult.getValue();
    let count: number;

    try {
      // UPDATE condicionado: la comprobación y la resta ocurren en la misma
      // sentencia, por lo que dos salidas concurrentes nunca dejan stock < 0.
      const result = await this._prismaService.product.updateMany({
        where: { id: idResult.getValue(), stock: { gte: amount } },
        data: { stock: { decrement: amount } },
      });
      count = result.count;
    } catch (error) {
      return this.failure(error, 'Error disminuyendo el stock del producto', {
        entity: PRODUCT_ENTITY,
        field: 'stock',
        operation: 'update',
      });
    }

    if (count === 0) {
      return Result.fail(
        RepositoryError.insufficientStock(
          'Stock insuficiente para el producto',
          {
            meta: { entity: PRODUCT_ENTITY, field: 'stock', operation: 'update' },
          },
        ),
      );
    }

    return Result.ok<void, RepositoryError>(undefined);
  }

  private validateStockQuantity(
    quantity: unknown,
  ): Result<number, RepositoryError> {
    if (
      typeof quantity !== 'number' ||
      !Number.isInteger(quantity) ||
      quantity <= 0
    ) {
      return Result.fail(
        RepositoryError.validation(
          'La cantidad de stock debe ser un entero mayor que cero',
          {
            meta: { entity: PRODUCT_ENTITY, field: 'stock', operation: 'update' },
          },
        ),
      );
    }

    return Result.ok<number, RepositoryError>(quantity);
  }

  private validateId(
    id: unknown,
    operation: RepositoryOperation,
  ): Result<string, RepositoryError> {
    if (typeof id !== 'string' || id.trim().length === 0) {
      return Result.fail(
        RepositoryError.validation('El ID del producto es obligatorio', {
          meta: { entity: PRODUCT_ENTITY, field: 'id', operation },
        }),
      );
    }

    const normalized = id.trim().toLowerCase();

    if (!UUID_PATTERN.test(normalized)) {
      return Result.fail(
        RepositoryError.validation('El ID del producto no es un UUID válido', {
          meta: { entity: PRODUCT_ENTITY, field: 'id', operation },
        }),
      );
    }

    return Result.ok<string, RepositoryError>(normalized);
  }

  private toDomainResult(
    record: PrismaProduct,
    operation: RepositoryOperation,
  ): Result<DomainProduct, RepositoryError> {
    try {
      return Result.ok(this.toDomain(record));
    } catch (error) {
      return Result.fail(
        RepositoryError.unknown(
          'Los datos almacenados del producto no son válidos',
          {
            cause: error,
            meta: { entity: PRODUCT_ENTITY, operation },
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

  private toDomain(product: PrismaProduct): DomainProduct {
    return DomainProduct.fromPersistence({
      id: product.id,
      categoryId: product.categoryId,
      name: product.name,
      price: Number(product.price),
      stock: Number(product.stock),
      isActive: product.isActive,
      createdAt: product.createdAt,
      updatedAt: product.updatedAt,
    });
  }
}
