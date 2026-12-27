import { Injectable } from '@nestjs/common';
import {
  Sale as DomainSale,
  PaymentTypeEnum,
  SaleStatusEnum,
} from 'src/domain/entities/sale.entity';
import {
  RepositoryError,
  RepositoryErrorMeta,
  RepositoryOperation,
} from 'src/domain/errors/repository.error';
import {
  SaleDetailDraft,
  SaleFilters,
  SalePaymentDraft,
  SaleRepository,
} from 'src/domain/repositories/sale.repository';
import { PageRequest, PageSlice } from 'src/domain/repositories/pagination';
import {
  PaymentType,
  Prisma,
  Sale as PrismaSale,
  SaleStatus,
} from 'src/generated/prisma/client';
import { PrismaService } from 'src/prisma/prisma.service';
import { Result } from 'src/shared/result';
import { mapPrismaError } from './prisma-error.mapper';
import { toPageArgs } from './page-args';
import { UUID_PATTERN } from 'src/shared/constants';

const SALE_ENTITY = 'Sale';

@Injectable()
export class PrismaSaleRepository implements SaleRepository {
  constructor(private readonly prismaService: PrismaService) {}

  withTransaction(tx: Prisma.TransactionClient): SaleRepository {
    return new PrismaSaleRepository(tx as unknown as PrismaService);
  }

  async register(
    sale: DomainSale,
    details: SaleDetailDraft[],
    payments: SalePaymentDraft[],
    idempotencyKey: string | null = null,
  ): Promise<Result<DomainSale, RepositoryError>> {
    let record: PrismaSale;

    try {
      const saleNumber = await this.takeNextSaleNumber();
      // Cabecera + detalle + pagos en un único create anidado: Prisma emite
      // los INSERT dentro de la transacción activa (la de la venta).
      record = await this.prismaService.sale.create({
        data: {
          saleNumber,
          cashRegisterId: sale.cashRegisterId,
          userId: sale.userId,
          customerId: sale.customerId,
          paymentType: sale.paymentType,
          total: sale.total,
          pendingBalance: sale.pendingBalance,
          status: sale.status,
          // UNIQUE: a concurrent sale with the same key fails with P2002.
          idempotencyKey,
          details: {
            // Producto XOR plan: el campo ausente queda `undefined` y Prisma
            // no lo envía (la columna queda NULL).
            create: details.map((detail) => ({
              productId: detail.productId,
              planId: detail.planId,
              description: detail.description,
              quantity: detail.quantity,
              unitPrice: detail.unitPrice,
              subtotal: detail.subtotal,
            })),
          },
          payments: {
            create: payments.map((payment) => ({
              cashRegisterId: payment.cashRegisterId,
              userId: payment.userId,
              amount: payment.amount,
              method: payment.method,
            })),
          },
        },
      });
    } catch (error) {
      return this.failure<DomainSale>(error, 'Error registrando la venta', {
        entity: SALE_ENTITY,
        operation: 'create',
      });
    }

    return this.toDomainResult(record, 'create');
  }

  /**
   * Next consecutive number. The UPDATE locks the counter row until the
   * sale's transaction ends: simultaneous sales wait their turn, and a
   * rollback gives the number back. Must run inside the sale's transaction.
   */
  private async takeNextSaleNumber(): Promise<number> {
    const rows = await this.prismaService.$queryRaw<
      Array<{ last_number: number }>
    >`
      UPDATE "sale_number_counter"
      SET "last_number" = "last_number" + 1
      WHERE "id" = 1
      RETURNING "last_number"`;

    if (rows.length === 0) {
      throw new Error('The sale number counter row is missing');
    }

    return Number(rows[0].last_number);
  }

  async findSaleNumbers(
    saleIds: string[],
  ): Promise<Result<Map<string, number>, RepositoryError>> {
    const distinctIds = [...new Set(saleIds)];
    if (distinctIds.length === 0) {
      return Result.ok(new Map());
    }

    try {
      const records = await this.prismaService.sale.findMany({
        where: { id: { in: distinctIds } },
        select: { id: true, saleNumber: true },
      });

      return Result.ok(
        new Map(records.map((record) => [record.id, record.saleNumber])),
      );
    } catch (error) {
      return this.failure(error, 'Error obteniendo los números de venta', {
        entity: SALE_ENTITY,
        operation: 'read',
      });
    }
  }

  async update(sale: DomainSale): Promise<Result<DomainSale, RepositoryError>> {
    const idResult = this.validateId(sale.id, 'update');
    if (idResult.isFailure()) {
      return Result.fail<DomainSale, RepositoryError>(idResult.getError());
    }

    let record: PrismaSale;

    try {
      record = await this.prismaService.sale.update({
        where: {
          id: idResult.getValue(),
        },
        data: {
          userId: sale.userId,
          customerId: sale.customerId,
          paymentType: sale.paymentType,
          total: sale.total,
          pendingBalance: sale.pendingBalance,
          status: sale.status,
          // Sin estos campos la cancelación quedaría a medias en BD
          // (status CANCELLED sin quién/cuándo/por qué).
          cancelledAt: sale.cancelledAt,
          cancelledById: sale.cancelledById,
          cancellationReason: sale.cancellationReason,
        },
      });
    } catch (error) {
      return this.failure<DomainSale>(error, 'Error actualizando la venta', {
        entity: SALE_ENTITY,
        field: 'id',
        operation: 'update',
      });
    }

    return this.toDomainResult(record, 'update');
  }

  async findById(
    saleId: string,
  ): Promise<Result<DomainSale | null, RepositoryError>> {
    const idResult = this.validateId(saleId, 'read');
    if (idResult.isFailure()) {
      return Result.fail<DomainSale | null, RepositoryError>(
        idResult.getError(),
      );
    }

    let record: PrismaSale | null;

    try {
      record = await this.prismaService.sale.findUnique({
        where: {
          id: idResult.getValue(),
        },
      });
    } catch (error) {
      return this.failure<DomainSale | null>(
        error,
        'Error obteniendo la venta',
        {
          entity: SALE_ENTITY,
          field: 'id',
          operation: 'read',
        },
      );
    }

    if (!record) {
      return Result.ok<DomainSale | null, RepositoryError>(null);
    }

    return this.toDomainResult(record, 'read');
  }

  async findByIdempotencyKey(
    idempotencyKey: string,
  ): Promise<Result<DomainSale | null, RepositoryError>> {
    const keyResult = this.validateId(
      idempotencyKey,
      'read',
      'La clave de idempotencia',
    );
    if (keyResult.isFailure()) {
      return Result.fail(keyResult.getError());
    }

    let record: PrismaSale | null;

    try {
      record = await this.prismaService.sale.findUnique({
        where: { idempotencyKey: keyResult.getValue() },
      });
    } catch (error) {
      return this.failure<DomainSale | null>(
        error,
        'Error obteniendo la venta por clave de idempotencia',
        { entity: SALE_ENTITY, field: 'idempotencyKey', operation: 'read' },
      );
    }

    if (!record) {
      return Result.ok<DomainSale | null, RepositoryError>(null);
    }

    return this.toDomainResult(record, 'read');
  }

  async findAll(
    filters: SaleFilters = {},
  ): Promise<Result<DomainSale[], RepositoryError>> {
    const whereResult = this.buildWhere(filters);
    if (whereResult.isFailure()) {
      return Result.fail(whereResult.getError());
    }
    const where = whereResult.getValue();

    let records: PrismaSale[];

    try {
      records = await this.prismaService.sale.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      });
    } catch (error) {
      return this.failure<DomainSale[]>(error, 'Error obteniendo las ventas', {
        entity: SALE_ENTITY,
        operation: 'read',
      });
    }

    const products: DomainSale[] = [];

    for (const record of records) {
      const mapped = this.toDomainResult(record, 'read');

      if (mapped.isFailure()) {
        return Result.fail<DomainSale[], RepositoryError>(mapped.getError());
      }

      products.push(mapped.getValue());
    }

    return Result.ok(products);
  }

  async findPage(
    filters: SaleFilters,
    page: PageRequest,
  ): Promise<Result<PageSlice<DomainSale>, RepositoryError>> {
    const pageArgs = toPageArgs(page, SALE_ENTITY);
    if (pageArgs.isFailure()) {
      return Result.fail(pageArgs.getError());
    }
    const whereResult = this.buildWhere(filters);
    if (whereResult.isFailure()) {
      return Result.fail(whereResult.getError());
    }
    const where = whereResult.getValue();

    let total: number;
    let records: PrismaSale[];

    try {
      // En serie: dentro de la transacción del UoW el cliente no admite
      // consultas en paralelo.
      total = await this.prismaService.sale.count({ where });
      records = await this.prismaService.sale.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        ...pageArgs.getValue(),
      });
    } catch (error) {
      return this.failure<PageSlice<DomainSale>>(
        error,
        'Error obteniendo las ventas',
        { entity: SALE_ENTITY, operation: 'read' },
      );
    }

    const items: DomainSale[] = [];
    for (const record of records) {
      const mapped = this.toDomainResult(record, 'read');
      if (mapped.isFailure()) {
        return Result.fail(mapped.getError());
      }
      items.push(mapped.getValue());
    }

    return Result.ok({ items, total });
  }

  /** `where` común de `findAll` y `findPage`. Valida antes de consultar. */
  private buildWhere(
    filters: SaleFilters,
  ): Result<Prisma.SaleWhereInput, RepositoryError> {
    const where: Prisma.SaleWhereInput = {};

    if (filters.cashRegisterId !== undefined) {
      const cashRegisterIdResult = this.validateId(
        filters.cashRegisterId,
        'read',
        'El ID de la caja',
      );

      if (cashRegisterIdResult.isFailure()) {
        return Result.fail<Prisma.SaleWhereInput, RepositoryError>(
          cashRegisterIdResult.getError(),
        );
      }

      where.cashRegisterId = cashRegisterIdResult.getValue();
    }

    if (filters.customerId !== undefined) {
      const customerIdResult = this.validateId(
        filters.customerId,
        'read',
        'El ID del cliente',
      );

      if (customerIdResult.isFailure()) {
        return Result.fail<Prisma.SaleWhereInput, RepositoryError>(
          customerIdResult.getError(),
        );
      }

      where.customerId = customerIdResult.getValue();
    }

    if (filters.saleNumber !== undefined) {
      where.saleNumber = filters.saleNumber;
    }

    if (filters.type !== undefined) {
      where.paymentType = filters.type;
    }

    if (filters.status !== undefined) {
      const status = MAP_STATUS_PRISMA[filters.status];
      if (status === undefined) {
        return Result.fail<Prisma.SaleWhereInput, RepositoryError>(
          RepositoryError.validation('Estado de venta no válido', {
            meta: { entity: SALE_ENTITY, field: 'status', operation: 'read' },
          }),
        );
      }
      where.status = status;
    }

    if (filters.startDate !== undefined || filters.endDate !== undefined) {
      where.createdAt = {
        gte: filters.startDate,
        lte: filters.endDate,
      };
    }

    return Result.ok(where);
  }

  private validateId(
    id: unknown,
    operation: RepositoryOperation,
    label = 'El ID de la venta',
  ): Result<string, RepositoryError> {
    if (typeof id !== 'string' || id.trim().length === 0) {
      return Result.fail<string, RepositoryError>(
        RepositoryError.validation(`${label} es obligatorio`, {
          meta: { entity: SALE_ENTITY, field: 'id', operation },
        }),
      );
    }

    const normalized = id.trim().toLowerCase();

    if (!UUID_PATTERN.test(normalized)) {
      return Result.fail<string, RepositoryError>(
        RepositoryError.validation(`${label} no es un UUID válido`, {
          meta: { entity: SALE_ENTITY, field: 'id', operation },
        }),
      );
    }

    return Result.ok<string, RepositoryError>(normalized);
  }

  private toDomainResult(
    record: PrismaSale,
    operation: RepositoryOperation,
  ): Result<DomainSale, RepositoryError> {
    try {
      return Result.ok<DomainSale, RepositoryError>(this.toDomain(record));
    } catch (error) {
      return Result.fail<DomainSale, RepositoryError>(
        RepositoryError.unknown(
          'Los datos almacenados del producto no son válidos',
          {
            cause: error,
            meta: { entity: SALE_ENTITY, operation },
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

  private toDomain(sale: PrismaSale): DomainSale {
    return DomainSale.fromPersistence({
      id: sale.id,
      saleNumber: sale.saleNumber,
      cashRegisterId: sale.cashRegisterId,
      userId: sale.userId,
      customerId: sale.customerId,
      paymentType: this.mapPaymentTypeDomain(sale.paymentType),
      total: Number(sale.total),
      pendingBalance: Number(sale.pendingBalance),
      status: this.mapStatusDomain(sale.status),
      createdAt: sale.createdAt,
      updatedAt: sale.updatedAt,
      cancelledAt: sale.cancelledAt,
      cancelledById: sale.cancelledById,
      cancellationReason: sale.cancellationReason,
    });
  }

  private mapPaymentTypeDomain(type: PaymentType): PaymentTypeEnum {
    return MAP_PAYMENT_TYPE_DOMAIN[type];
  }

  private mapStatusDomain(status: SaleStatus): SaleStatusEnum {
    return MAP_STATUS_DOMAIN[status];
  }
}

export const MAP_PAYMENT_TYPE_DOMAIN: Record<PaymentType, PaymentTypeEnum> = {
  [PaymentType.CASH]: PaymentTypeEnum.CASH,
  [PaymentType.INSTALLMENTS]: PaymentTypeEnum.INSTALLMENTS,
};

export const MAP_STATUS_DOMAIN: Record<SaleStatus, SaleStatusEnum> = {
  [SaleStatus.PAID]: SaleStatusEnum.PAID,
  [SaleStatus.CANCELLED]: SaleStatusEnum.CANCELLED,
  [SaleStatus.PENDING]: SaleStatusEnum.PENDING,
};

const MAP_STATUS_PRISMA: Record<SaleStatusEnum, SaleStatus> = {
  [SaleStatusEnum.PAID]: SaleStatus.PAID,
  [SaleStatusEnum.CANCELLED]: SaleStatus.CANCELLED,
  [SaleStatusEnum.PENDING]: SaleStatus.PENDING,
};
