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
import {
  PaymentType,
  Prisma,
  Sale as PrismaSale,
  SaleStatus,
} from 'src/generated/prisma/client';
import { PrismaService } from 'src/prisma/prisma.service';
import { Result } from 'src/shared/result';
import { mapPrismaError } from './prisma-error.mapper';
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
  ): Promise<Result<DomainSale, RepositoryError>> {
    let record: PrismaSale;

    try {
      // Cabecera + detalle + pagos en un único create anidado: Prisma emite
      // los INSERT dentro de la transacción activa (la de la venta).
      record = await this.prismaService.sale.create({
        data: {
          cashRegisterId: sale.cashRegisterId,
          userId: sale.userId,
          customerId: sale.customerId,
          paymentType: sale.paymentType,
          total: sale.total,
          pendingBalance: sale.pendingBalance,
          status: sale.status,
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

  async findAll(
    filters: SaleFilters = {},
  ): Promise<Result<DomainSale[], RepositoryError>> {
    const where: Prisma.SaleWhereInput = {};

    if (filters.cashRegisterId !== undefined) {
      const cashRegisterIdResult = this.validateId(
        filters.cashRegisterId,
        'read',
        'El ID de la caja',
      );

      if (cashRegisterIdResult.isFailure()) {
        return Result.fail<DomainSale[], RepositoryError>(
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
        return Result.fail<DomainSale[], RepositoryError>(
          customerIdResult.getError(),
        );
      }

      where.customerId = customerIdResult.getValue();
    }

    if (filters.type !== undefined) {
      where.paymentType = filters.type;
    }

    if (filters.status !== undefined) {
      const status = MAP_STATUS_PRISMA[filters.status];
      if (status === undefined) {
        return Result.fail<DomainSale[], RepositoryError>(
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
