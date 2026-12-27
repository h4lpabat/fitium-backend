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
import {
  CashRegisterPaymentsByMethod,
  CashRegisterRepository,
  CashRegisterSummaryTotals,
  CloseCashRegisterCommand,
} from 'src/domain/repositories/cash-register.repository';
import {
  CashRegisterStatus,
  PaymentMethod,
  Prisma,
  CashRegister as PrismaCashRegister,
  SaleStatus,
} from 'src/generated/prisma/client';
import { PrismaService } from 'src/prisma/prisma.service';
import { Result } from 'src/shared/result';
import { mapPrismaError } from './prisma-error.mapper';
import { UUID_PATTERN } from 'src/shared/constants';

const CASH_REGISTER_ENTITY = 'CASH_REGISTER';

@Injectable()
export class PrismaCashRegisterRepository implements CashRegisterRepository {
  constructor(private readonly _prismaService: PrismaService) {}

  withTransaction(tx: Prisma.TransactionClient): CashRegisterRepository {
    return new PrismaCashRegisterRepository(tx as unknown as PrismaService);
  }

  async create(
    cashRegister: DomainCashRegister,
  ): Promise<Result<DomainCashRegister, RepositoryError>> {
    let record: PrismaCashRegister;

    try {
      // Two simultaneous openings may read the same number: the unique indexes
      // (single open register, register number) reject one with P2002.
      const { _max: last } = await this._prismaService.cashRegister.aggregate({
        _max: { registerNumber: true },
      });

      record = await this._prismaService.cashRegister.create({
        data: {
          registerNumber: (last.registerNumber ?? 0) + 1,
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

  async lockOpenForSale(
    cashRegisterId: string,
  ): Promise<Result<boolean, RepositoryError>> {
    // Validar antes de consultar: en PostgreSQL una sentencia fallida aborta
    // la transacción entera, y un id mal formado daría 22P02.
    const idResult = this.validateId(cashRegisterId, 'read');
    if (idResult.isFailure()) {
      return Result.fail(idResult.getError());
    }

    let rows: Array<{ id: string }>;

    try {
      // Plantilla etiquetada: `${...}` viaja como parámetro ($1), nunca se
      // concatena. El cast `::uuid` evita `uuid = text` si el driver envía el
      // parámetro como texto. FOR SHARE (y no FOR KEY SHARE, que es lo que
      // toman los INSERT con FK) es lo que entra en conflicto con el UPDATE
      // del cierre.
      rows = await this._prismaService.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "cash_registers"
        WHERE "id" = ${idResult.getValue()}::uuid
          AND "status" = 'OPEN'
        FOR SHARE`;
    } catch (error) {
      return this.failure(error, 'Error bloqueando la caja', {
        entity: CASH_REGISTER_ENTITY,
        field: 'id',
        operation: 'read',
      });
    }

    return Result.ok(Array.isArray(rows) && rows.length > 0);
  }

  async closeIfOpen(
    command: CloseCashRegisterCommand,
  ): Promise<Result<boolean, RepositoryError>> {
    const idResult = this.validateId(command.id, 'update');
    if (idResult.isFailure()) {
      return Result.fail(idResult.getError());
    }

    let count: number;

    try {
      const result = await this._prismaService.cashRegister.updateMany({
        where: {
          id: idResult.getValue(),
          status: CashRegisterStatus.OPEN,
        },
        data: {
          status: CashRegisterStatus.CLOSED,
          closedAt: command.closedAt,
          closedById: command.closedById,
          countedAmount: command.countedAmount,
        },
      });
      count = result.count;
    } catch (error) {
      return this.failure(error, 'Error cerrando la caja', {
        entity: CASH_REGISTER_ENTITY,
        field: 'id',
        operation: 'update',
      });
    }

    return Result.ok(count > 0);
  }

  async sumCashPayments(
    cashRegisterId: string,
  ): Promise<Result<number, RepositoryError>> {
    const idResult = this.validateId(cashRegisterId, 'read');
    if (idResult.isFailure()) {
      return Result.fail(idResult.getError());
    }

    let sum: number | null;

    try {
      // SUM en la base de datos (no en memoria). `aggregate` devuelve number
      // (un SUM crudo de PostgreSQL llegaría como BigInt).
      const result = await this._prismaService.payment.aggregate({
        _sum: { amount: true },
        where: this.registerPaymentsWhere(
          idResult.getValue(),
          PaymentMethod.CASH,
        ),
      });
      sum = result._sum.amount;
    } catch (error) {
      return this.failure(error, 'Error calculando el efectivo de la caja', {
        entity: CASH_REGISTER_ENTITY,
        field: 'id',
        operation: 'read',
      });
    }

    return Result.ok(sum === null || sum === undefined ? 0 : Number(sum));
  }

  async saveExpectedAmount(
    cashRegisterId: string,
    expectedAmount: number,
  ): Promise<Result<DomainCashRegister, RepositoryError>> {
    const idResult = this.validateId(cashRegisterId, 'update');
    if (idResult.isFailure()) {
      return Result.fail(idResult.getError());
    }

    let record: PrismaCashRegister;

    try {
      record = await this._prismaService.cashRegister.update({
        where: { id: idResult.getValue() },
        data: { expectedAmount },
      });
    } catch (error) {
      return this.failure(error, 'Error guardando el monto esperado', {
        entity: CASH_REGISTER_ENTITY,
        field: 'id',
        operation: 'update',
      });
    }

    return this.toDomainResult(record, 'update');
  }

  async getSummaryTotals(
    cashRegisterId: string,
  ): Promise<Result<CashRegisterSummaryTotals, RepositoryError>> {
    const idResult = this.validateId(cashRegisterId, 'read');
    if (idResult.isFailure()) {
      return Result.fail(idResult.getError());
    }
    const id = idResult.getValue();

    let paymentGroups: Array<{
      method: PaymentMethod;
      _sum: { amount: number | null };
    }>;
    let saleGroups: Array<{
      status: SaleStatus;
      _count: { _all: number };
      _sum: { pendingBalance: number | null };
    }>;

    try {
      // Dos agregaciones en la BD (sin traer filas) dentro de UNA transacción
      // REPEATABLE READ de solo lectura: ambas ven la misma instantánea, así
      // una venta confirmada entre las dos no aparece en una y no en la otra.
      // En serie: un cliente de transacción interactiva no admite consultas
      // en paralelo. Con el cliente raíz abre su propia transacción; sobre
      // un cliente de transacción (withTransaction) no existe `$transaction`:
      // se usa esa misma transacción (ya da una instantánea coherente según
      // su aislamiento) y las agregaciones van en serie sobre ella.
      const aggregate = async (tx: Prisma.TransactionClient) => {
        const payments = await tx.payment.groupBy({
          by: ['method'],
          _sum: { amount: true },
          where: this.registerPaymentsWhere(id),
        });
        const sales = await tx.sale.groupBy({
          by: ['status'],
          _count: { _all: true },
          _sum: { pendingBalance: true },
          where: { cashRegisterId: id },
        });
        return [payments, sales] as const;
      };
      const client = this._prismaService as Partial<PrismaService>;
      if (typeof client.$transaction !== 'function') {
        [paymentGroups, saleGroups] = await aggregate(
          this._prismaService as unknown as Prisma.TransactionClient,
        );
      } else {
        [paymentGroups, saleGroups] = await this._prismaService.$transaction(
          async (tx) => {
            // Prisma no tiene opción "read only": se fija en la propia
            // transacción (PostgreSQL permite pasar a READ ONLY en cualquier
            // momento antes de escribir).
            await tx.$executeRaw`SET TRANSACTION READ ONLY`;
            return aggregate(tx);
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
        );
      }
    } catch (error) {
      return this.failure(error, 'Error calculando el resumen de la caja', {
        entity: CASH_REGISTER_ENTITY,
        field: 'id',
        operation: 'read',
      });
    }

    const paymentsByMethod: CashRegisterPaymentsByMethod = {
      CASH: 0,
      CARD: 0,
      TRANSFER: 0,
    };
    for (const group of paymentGroups) {
      paymentsByMethod[group.method] = toInt(group._sum.amount);
    }

    let salesCount = 0;
    let cancelledSalesCount = 0;
    let pendingBalanceTotal = 0;
    for (const group of saleGroups) {
      const count = toInt(group._count._all);
      if (group.status === SaleStatus.CANCELLED) {
        cancelledSalesCount += count;
        continue;
      }
      salesCount += count;
      if (group.status === SaleStatus.PENDING) {
        pendingBalanceTotal += toInt(group._sum.pendingBalance);
      }
    }

    return Result.ok({
      paymentsByMethod,
      salesCount,
      cancelledSalesCount,
      pendingBalanceTotal,
    });
  }

  /**
   * Único filtro de "pagos que cuentan en la caja": registrados en ella
   * (payments.cashRegisterId) y de una venta no cancelada. Lo usan el cierre
   * (`sumCashPayments`) y el resumen, para que no diverjan.
   */
  private registerPaymentsWhere(
    cashRegisterId: string,
    method?: PaymentMethod,
  ): Prisma.PaymentWhereInput {
    return {
      cashRegisterId,
      ...(method === undefined ? {} : { method }),
      sale: {
        status: { not: SaleStatus.CANCELLED },
      },
    };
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
        RepositoryError.unknown(
          'Los datos almacenados de la caja no son válidos',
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
      registerNumber: cashRegister.registerNumber,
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

function toInt(value: number | bigint | null | undefined): number {
  return value === null || value === undefined ? 0 : Number(value);
}

const DOMAIN_STATUS_MAPPER: Record<CashRegisterStatus, CashRegisterStatusEnum> =
  {
    [CashRegisterStatus.OPEN]: CashRegisterStatusEnum.OPEN,
    [CashRegisterStatus.CLOSED]: CashRegisterStatusEnum.CLOSED,
  };
