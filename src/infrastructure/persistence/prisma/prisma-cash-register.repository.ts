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
  CashRegisterRepository,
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
        where: {
          cashRegisterId: idResult.getValue(),
          method: PaymentMethod.CASH,
          sale: {
            status: { not: SaleStatus.CANCELLED },
          },
        },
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
