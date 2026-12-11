import { Injectable } from '@nestjs/common';
import { Payment as DomainPayment } from 'src/domain/entities/payment.entity';
import { PaymentMethodEnum } from 'src/domain/entities/sale.entity';
import {
  RepositoryError,
  RepositoryErrorMeta,
  RepositoryOperation,
} from 'src/domain/errors/repository.error';
import {
  PaymentFilters,
  PaymentRepository,
} from 'src/domain/repositories/payment.repository';
import {
  PaymentMethod,
  Prisma,
  Payment as PrismaPayment,
} from 'src/generated/prisma/client';
import { PrismaService } from 'src/prisma/prisma.service';
import { UUID_PATTERN } from 'src/shared/constants';
import { Result } from 'src/shared/result';
import { mapPrismaError } from './prisma-error.mapper';

const PAYMENT_ENTITY = 'Payment';

type IdField = 'id' | 'saleId' | 'cashRegisterId' | 'idempotencyKey';

const ID_LABEL: Record<IdField, string> = {
  id: 'El ID del pago',
  saleId: 'El ID de la venta',
  cashRegisterId: 'El ID de la caja',
  idempotencyKey: 'La clave de idempotencia',
};

@Injectable()
export class PrismaPaymentRepository implements PaymentRepository {
  constructor(private readonly _prismaService: PrismaService) {}

  withTransaction(tx: Prisma.TransactionClient): PaymentRepository {
    return new PrismaPaymentRepository(tx as unknown as PrismaService);
  }

  async create(
    payment: DomainPayment,
    idempotencyKey: string | null = null,
  ): Promise<Result<DomainPayment, RepositoryError>> {
    let record: PrismaPayment;

    try {
      record = await this._prismaService.payment.create({
        data: {
          saleId: payment.saleId,
          cashRegisterId: payment.cashRegisterId,
          userId: payment.userId,
          amount: payment.amount,
          method: PRISMA_METHOD_MAPPER[payment.method],
          // UNIQUE: a concurrent payment with the same key fails with P2002.
          idempotencyKey,
        },
      });
    } catch (error) {
      return this.failure<DomainPayment>(error, 'Error registrando el pago', {
        entity: PAYMENT_ENTITY,
        operation: 'create',
      });
    }

    return this.toDomainResult(record, 'create');
  }

  async findById(
    id: string,
  ): Promise<Result<DomainPayment | null, RepositoryError>> {
    const idResult = this.validateId(id, 'id', 'read');
    if (idResult.isFailure()) {
      return Result.fail<DomainPayment | null, RepositoryError>(
        idResult.getError(),
      );
    }

    let record: PrismaPayment | null;

    try {
      record = await this._prismaService.payment.findUnique({
        where: { id: idResult.getValue() },
      });
    } catch (error) {
      return this.failure<DomainPayment | null>(
        error,
        'Error obteniendo el pago',
        { entity: PAYMENT_ENTITY, field: 'id', operation: 'read' },
      );
    }

    if (!record) {
      return Result.ok<DomainPayment | null, RepositoryError>(null);
    }

    return this.toDomainResult(record, 'read');
  }

  async findByIdempotencyKey(
    idempotencyKey: string,
  ): Promise<Result<DomainPayment | null, RepositoryError>> {
    const keyResult = this.validateId(idempotencyKey, 'idempotencyKey', 'read');
    if (keyResult.isFailure()) {
      return Result.fail(keyResult.getError());
    }

    let record: PrismaPayment | null;

    try {
      record = await this._prismaService.payment.findUnique({
        where: { idempotencyKey: keyResult.getValue() },
      });
    } catch (error) {
      return this.failure<DomainPayment | null>(
        error,
        'Error obteniendo el pago por clave de idempotencia',
        {
          entity: PAYMENT_ENTITY,
          field: 'idempotencyKey',
          operation: 'read',
        },
      );
    }

    if (!record) {
      return Result.ok<DomainPayment | null, RepositoryError>(null);
    }

    return this.toDomainResult(record, 'read');
  }

  async findBySaleId(
    saleId: string,
  ): Promise<Result<DomainPayment[], RepositoryError>> {
    const saleIdResult = this.validateId(saleId, 'saleId', 'read');
    if (saleIdResult.isFailure()) {
      return Result.fail<DomainPayment[], RepositoryError>(
        saleIdResult.getError(),
      );
    }

    let records: PrismaPayment[];

    try {
      records = await this._prismaService.payment.findMany({
        where: { saleId: saleIdResult.getValue() },
        // Historial de abonos: el más antiguo primero; `id` desempata pagos
        // creados en el mismo instante para que el orden sea estable.
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
    } catch (error) {
      return this.failure<DomainPayment[]>(
        error,
        'Error obteniendo los pagos de la venta',
        { entity: PAYMENT_ENTITY, field: 'saleId', operation: 'read' },
      );
    }

    return this.toDomainList(records);
  }

  async findAll(
    filters: PaymentFilters = {},
  ): Promise<Result<DomainPayment[], RepositoryError>> {
    const where: Prisma.PaymentWhereInput = {};

    if (filters.cashRegisterId !== undefined) {
      const result = this.validateId(
        filters.cashRegisterId,
        'cashRegisterId',
        'read',
      );
      if (result.isFailure()) {
        return Result.fail<DomainPayment[], RepositoryError>(result.getError());
      }
      where.cashRegisterId = result.getValue();
    }

    if (filters.saleId !== undefined) {
      const result = this.validateId(filters.saleId, 'saleId', 'read');
      if (result.isFailure()) {
        return Result.fail<DomainPayment[], RepositoryError>(result.getError());
      }
      where.saleId = result.getValue();
    }

    if (filters.startDate !== undefined || filters.endDate !== undefined) {
      where.createdAt = {
        gte: filters.startDate,
        lte: filters.endDate,
      };
    }

    let records: PrismaPayment[];

    try {
      records = await this._prismaService.payment.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      });
    } catch (error) {
      return this.failure<DomainPayment[]>(
        error,
        'Error obteniendo los pagos',
        {
          entity: PAYMENT_ENTITY,
          operation: 'read',
        },
      );
    }

    return this.toDomainList(records);
  }

  async lockSaleForPayment(
    saleId: string,
  ): Promise<Result<boolean, RepositoryError>> {
    // Validar antes de consultar: en PostgreSQL una sentencia fallida aborta
    // la transacción entera, y un id mal formado daría 22P02.
    const saleIdResult = this.validateId(saleId, 'saleId', 'read');
    if (saleIdResult.isFailure()) {
      return Result.fail(saleIdResult.getError());
    }

    let rows: Array<{ id: string }>;

    try {
      // Plantilla etiquetada: `${...}` viaja como parámetro ($1), nunca se
      // concatena. El cast `::uuid` evita `uuid = text` si el driver envía el
      // parámetro como texto. FOR UPDATE: bloqueo exclusivo de la fila de la
      // venta hasta el commit/rollback; un segundo abono a la misma venta
      // espera aquí y, al continuar, lee el saldo ya actualizado.
      rows = await this._prismaService.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "sales"
        WHERE "id" = ${saleIdResult.getValue()}::uuid
        FOR UPDATE`;
    } catch (error) {
      return this.failure(error, 'Error bloqueando la venta', {
        entity: PAYMENT_ENTITY,
        field: 'saleId',
        operation: 'read',
      });
    }

    return Result.ok(Array.isArray(rows) && rows.length > 0);
  }

  // ==========================================================================
  // Helpers
  // ==========================================================================

  /**
   * Valida el ID antes de tocar la base de datos. Evita un viaje innecesario
   * y convierte un error de driver (`22P02`) en un error de validación claro.
   */
  private validateId(
    id: unknown,
    field: IdField,
    operation: RepositoryOperation,
  ): Result<string, RepositoryError> {
    if (typeof id !== 'string' || id.trim().length === 0) {
      return Result.fail<string, RepositoryError>(
        RepositoryError.validation(`${ID_LABEL[field]} es obligatorio`, {
          meta: { entity: PAYMENT_ENTITY, field, operation },
        }),
      );
    }

    const normalized = id.trim().toLowerCase();

    if (!UUID_PATTERN.test(normalized)) {
      return Result.fail<string, RepositoryError>(
        RepositoryError.validation(`${ID_LABEL[field]} no es un UUID válido`, {
          meta: { entity: PAYMENT_ENTITY, field, operation },
        }),
      );
    }

    return Result.ok<string, RepositoryError>(normalized);
  }

  private toDomainList(
    records: PrismaPayment[],
  ): Result<DomainPayment[], RepositoryError> {
    const payments: DomainPayment[] = [];

    for (const record of records) {
      const mapped = this.toDomainResult(record, 'read');
      if (mapped.isFailure()) {
        return Result.fail<DomainPayment[], RepositoryError>(mapped.getError());
      }
      payments.push(mapped.getValue());
    }

    return Result.ok(payments);
  }

  /**
   * Separa los errores de persistencia de los de mapeo: si `fromPersistence`
   * llegara a lanzar, no se debe reportar como un fallo de conexión.
   */
  private toDomainResult(
    record: PrismaPayment,
    operation: RepositoryOperation,
  ): Result<DomainPayment, RepositoryError> {
    try {
      return Result.ok<DomainPayment, RepositoryError>(this.toDomain(record));
    } catch (error) {
      return Result.fail<DomainPayment, RepositoryError>(
        RepositoryError.unknown(
          'Los datos almacenados del pago no son válidos',
          {
            cause: error,
            meta: { entity: PAYMENT_ENTITY, operation },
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

  private toDomain(payment: PrismaPayment): DomainPayment {
    const method = DOMAIN_METHOD_MAPPER[payment.method];
    if (method === undefined) {
      throw new Error(`Medio de pago desconocido: ${String(payment.method)}`);
    }

    return DomainPayment.fromPersistence({
      id: payment.id,
      saleId: payment.saleId,
      cashRegisterId: payment.cashRegisterId,
      userId: payment.userId,
      amount: Number(payment.amount),
      method,
      createdAt: payment.createdAt,
      updatedAt: payment.updatedAt,
    });
  }
}

const DOMAIN_METHOD_MAPPER: Record<PaymentMethod, PaymentMethodEnum> = {
  [PaymentMethod.CASH]: PaymentMethodEnum.CASH,
  [PaymentMethod.CARD]: PaymentMethodEnum.CARD,
  [PaymentMethod.TRANSFER]: PaymentMethodEnum.TRANSFER,
};

const PRISMA_METHOD_MAPPER: Record<PaymentMethodEnum, PaymentMethod> = {
  [PaymentMethodEnum.CASH]: PaymentMethod.CASH,
  [PaymentMethodEnum.CARD]: PaymentMethod.CARD,
  [PaymentMethodEnum.TRANSFER]: PaymentMethod.TRANSFER,
};
