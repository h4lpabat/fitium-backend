import { Injectable } from '@nestjs/common';
import { Membership as DomainMembership } from 'src/domain/entities/membership.entity';
import { MembershipStatusEnum } from 'src/domain/enums/membership-status.enum';
import {
  RepositoryError,
  RepositoryErrorMeta,
  RepositoryOperation,
} from 'src/domain/errors/repository.error';
import {
  LaterChainedMembership,
  MembershipFilters,
  MembershipRepository,
} from 'src/domain/repositories/membership.repository';
import {
  PageRequest,
  PageSlice,
} from 'src/domain/repositories/pagination';
import {
  MembershipStatus,
  Prisma,
  Membership as PrismaMembership,
  SaleStatus,
} from 'src/generated/prisma/client';
import { PrismaService } from 'src/prisma/prisma.service';
import { UUID_PATTERN } from 'src/shared/constants';
import { Result } from 'src/shared/result';
import { toPageArgs } from './page-args';
import { mapPrismaError } from './prisma-error.mapper';

const MEMBERSHIP_ENTITY = 'Membership';

/** Orden de `findAll`: inicio más reciente primero; `id` desempata. */
const MEMBERSHIP_ORDER: Prisma.MembershipOrderByWithRelationInput[] = [
  { startDate: 'desc' },
  { createdAt: 'desc' },
  { id: 'desc' },
];

/**
 * Orden de los listados paginados (`findPage`): creación más reciente
 * primero, `id` desempata para que las páginas sean estables.
 */
const MEMBERSHIP_PAGE_ORDER: Prisma.MembershipOrderByWithRelationInput[] = [
  { createdAt: 'desc' },
  { id: 'desc' },
];

type IdField = 'id' | 'customerId' | 'saleId';

const ID_LABEL: Record<IdField, string> = {
  id: 'El ID de la membresía',
  customerId: 'El ID del cliente',
  saleId: 'El ID de la venta',
};

@Injectable()
export class PrismaMembershipRepository implements MembershipRepository {
  constructor(private readonly _client: PrismaService) {}

  withTransaction(tx: Prisma.TransactionClient): MembershipRepository {
    return new PrismaMembershipRepository(tx as unknown as PrismaService);
  }

  async create(
    membership: DomainMembership,
  ): Promise<Result<DomainMembership, RepositoryError>> {
    let record: PrismaMembership;

    try {
      record = await this._client.membership.create({
        data: {
          customerId: membership.customerId,
          planId: membership.planId,
          saleId: membership.saleId,
          startDate: membership.startDate,
          endDate: membership.endDate,
          status: PRISMA_STATUS[membership.status],
        },
      });
    } catch (error) {
      return this.failure(error, 'Error registrando la membresía', {
        entity: MEMBERSHIP_ENTITY,
        operation: 'create',
      });
    }

    return this.toDomainResult(record, 'create');
  }

  async findById(
    id: string,
  ): Promise<Result<DomainMembership | null, RepositoryError>> {
    const idResult = this.validateId(id, 'id', 'read');
    if (idResult.isFailure()) {
      return Result.fail(idResult.getError());
    }

    let record: PrismaMembership | null;

    try {
      record = await this._client.membership.findUnique({
        where: { id: idResult.getValue() },
      });
    } catch (error) {
      return this.failure(error, 'Error obteniendo la membresía', {
        entity: MEMBERSHIP_ENTITY,
        field: 'id',
        operation: 'read',
      });
    }

    if (!record) {
      return Result.ok<DomainMembership | null, RepositoryError>(null);
    }

    return this.toDomainResult(record, 'read');
  }

  async findAll(
    filters: MembershipFilters = {},
  ): Promise<Result<DomainMembership[], RepositoryError>> {
    const whereResult = this.buildWhere(filters);
    if (whereResult.isFailure()) {
      return Result.fail(whereResult.getError());
    }
    const where = whereResult.getValue();

    let records: PrismaMembership[];

    try {
      records = await this._client.membership.findMany({
        where,
        orderBy: MEMBERSHIP_ORDER,
      });
    } catch (error) {
      return this.failure(error, 'Error obteniendo las membresías', {
        entity: MEMBERSHIP_ENTITY,
        operation: 'read',
      });
    }

    const memberships: DomainMembership[] = [];
    for (const record of records) {
      const mapped = this.toDomainResult(record, 'read');
      if (mapped.isFailure()) {
        return Result.fail(mapped.getError());
      }
      memberships.push(mapped.getValue());
    }

    return Result.ok(memberships);
  }

  async findPage(
    filters: MembershipFilters,
    page: PageRequest,
  ): Promise<Result<PageSlice<DomainMembership>, RepositoryError>> {
    const pageArgs = toPageArgs(page, MEMBERSHIP_ENTITY);
    if (pageArgs.isFailure()) {
      return Result.fail(pageArgs.getError());
    }
    const whereResult = this.buildWhere(filters);
    if (whereResult.isFailure()) {
      return Result.fail(whereResult.getError());
    }
    const where = whereResult.getValue();

    let total: number;
    let records: PrismaMembership[];

    try {
      // En serie: dentro de la transacción del UoW el cliente no admite
      // consultas en paralelo.
      total = await this._client.membership.count({ where });
      records = await this._client.membership.findMany({
        where,
        orderBy: MEMBERSHIP_PAGE_ORDER,
        ...pageArgs.getValue(),
      });
    } catch (error) {
      return this.failure(error, 'Error obteniendo las membresías', {
        entity: MEMBERSHIP_ENTITY,
        operation: 'read',
      });
    }

    const items: DomainMembership[] = [];
    for (const record of records) {
      const mapped = this.toDomainResult(record, 'read');
      if (mapped.isFailure()) {
        return Result.fail(mapped.getError());
      }
      items.push(mapped.getValue());
    }

    return Result.ok({ items, total });
  }

  async expireOverdue(
    today: Date,
    customerId?: string,
  ): Promise<Result<number, RepositoryError>> {
    const todayResult = this.validateCalendarDate(today, 'update');
    if (todayResult.isFailure()) {
      return Result.fail(todayResult.getError());
    }

    let customerFilter = Prisma.empty;
    if (customerId !== undefined) {
      const idResult = this.validateId(customerId, 'customerId', 'update');
      if (idResult.isFailure()) {
        return Result.fail(idResult.getError());
      }
      customerFilter = Prisma.sql`AND "customer_id" = ${idResult.getValue()}::uuid`;
    }

    let affected: number;

    try {
      // UN solo UPDATE. La subconsulta con FOR UPDATE SKIP LOCKED evita
      // esperar filas que otra transacción tenga bloqueadas (p. ej. otra
      // expiración concurrente): no hay espera ni ciclo de bloqueos posible.
      // `updated_at` se fija a mano porque @updatedAt solo lo mantiene el
      // cliente de Prisma en sus propios update. NO se usa NOW(): la columna
      // es TIMESTAMP sin zona y NOW() se escribiría con el TimeZone de la
      // sesión (p. ej. America/Bogota), mientras Prisma escribe en UTC. El
      // instante va como parámetro: el adaptador pg lo serializa en UTC sin
      // desfase y `::timestamp` evita que PostgreSQL lo reinterprete con la
      // zona de la sesión. Fecha de corte como texto ISO con `::date` para
      // que el driver no la convierta con la zona del servidor.
      const now = new Date();
      affected = await this._client.$executeRaw`
        UPDATE "memberships"
        SET "status" = 'EXPIRED'::"membership_status",
            "updated_at" = ${now}::timestamp
        WHERE "id" IN (
          SELECT "id"
          FROM "memberships"
          WHERE "status" = 'ACTIVE'::"membership_status"
            AND "end_date" <= ${todayResult.getValue()}::date
            ${customerFilter}
          FOR UPDATE SKIP LOCKED
        )`;
    } catch (error) {
      return this.failure(error, 'Error expirando membresías vencidas', {
        entity: MEMBERSHIP_ENTITY,
        operation: 'update',
      });
    }

    return Result.ok(Number(affected));
  }

  async findLatestActiveEndDate(
    customerId: string,
    today: Date,
  ): Promise<Result<Date | null, RepositoryError>> {
    const idResult = this.validateId(customerId, 'customerId', 'read');
    if (idResult.isFailure()) {
      return Result.fail(idResult.getError());
    }
    if (!(today instanceof Date) || Number.isNaN(today.getTime())) {
      return Result.fail(this.invalidDate('read'));
    }

    let latest: Date | null;

    try {
      const aggregate = await this._client.membership.aggregate({
        _max: { endDate: true },
        where: {
          customerId: idResult.getValue(),
          status: MembershipStatus.ACTIVE,
          endDate: { gt: today },
        },
      });
      latest = aggregate._max.endDate ?? null;
    } catch (error) {
      return this.failure(error, 'Error obteniendo la membresía vigente', {
        entity: MEMBERSHIP_ENTITY,
        field: 'customerId',
        operation: 'read',
      });
    }

    return Result.ok<Date | null, RepositoryError>(
      latest === null ? null : toCalendarDate(latest),
    );
  }

  async lockCustomer(
    customerId: string,
  ): Promise<Result<boolean, RepositoryError>> {
    // Validar antes de consultar: en PostgreSQL una sentencia fallida aborta
    // la transacción entera, y un id mal formado daría 22P02.
    const idResult = this.validateId(customerId, 'customerId', 'read');
    if (idResult.isFailure()) {
      return Result.fail(idResult.getError());
    }

    let rows: Array<{ id: string }>;

    try {
      // FOR NO KEY UPDATE (no FOR UPDATE): se serializa con otra venta de
      // plan del mismo cliente (NO KEY UPDATE choca consigo mismo), pero NO
      // choca con el FOR KEY SHARE que toma la FK al insertar una venta o
      // una membresía de ese cliente en otra transacción. Con FOR UPDATE, una
      // venta de solo productos que ya bloqueó un producto y espera la FK del
      // cliente podría hacer deadlock con esta venta, que espera ese producto.
      rows = await this._client.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "customers"
        WHERE "id" = ${idResult.getValue()}::uuid
        FOR NO KEY UPDATE`;
    } catch (error) {
      return this.failure(error, 'Error bloqueando el cliente', {
        entity: MEMBERSHIP_ENTITY,
        field: 'customerId',
        operation: 'read',
      });
    }

    return Result.ok(Array.isArray(rows) && rows.length > 0);
  }

  async cancelActiveBySaleId(
    saleId: string,
    today: Date,
  ): Promise<Result<number, RepositoryError>> {
    // Validar antes de escribir: una sentencia fallida aborta la transacción.
    const idResult = this.validateId(saleId, 'saleId', 'update');
    if (idResult.isFailure()) {
      return Result.fail(idResult.getError());
    }
    if (!(today instanceof Date) || Number.isNaN(today.getTime())) {
      return Result.fail(this.invalidDate('update'));
    }

    let affected: number;

    try {
      // UN solo UPDATE con la precondición en el WHERE: una membresía que
      // otra transacción acabe de marcar EXPIRED no se pisa. Prisma mantiene
      // `updated_at` (@updatedAt) también en updateMany.
      const result = await this._client.membership.updateMany({
        where: {
          saleId: idResult.getValue(),
          status: MembershipStatus.ACTIVE,
          endDate: { gt: today },
        },
        data: { status: MembershipStatus.CANCELLED },
      });
      affected = result.count;
    } catch (error) {
      return this.failure(
        error,
        'Error cancelando las membresías de la venta',
        {
          entity: MEMBERSHIP_ENTITY,
          field: 'saleId',
          operation: 'update',
        },
      );
    }

    return Result.ok(Number(affected));
  }

  async findLaterChained(params: {
    customerId: string;
    fromDate: Date;
    excludeSaleId: string;
  }): Promise<Result<LaterChainedMembership | null, RepositoryError>> {
    // Validar antes de consultar: una sentencia fallida aborta la transacción.
    const customerResult = this.validateId(
      params.customerId,
      'customerId',
      'read',
    );
    if (customerResult.isFailure()) {
      return Result.fail(customerResult.getError());
    }
    const saleResult = this.validateId(params.excludeSaleId, 'saleId', 'read');
    if (saleResult.isFailure()) {
      return Result.fail(saleResult.getError());
    }
    if (
      !(params.fromDate instanceof Date) ||
      Number.isNaN(params.fromDate.getTime())
    ) {
      return Result.fail(this.invalidDate('read'));
    }

    let record: { id: string; saleId: string } | null;

    try {
      record = await this._client.membership.findFirst({
        where: {
          customerId: customerResult.getValue(),
          status: MembershipStatus.ACTIVE,
          saleId: { not: saleResult.getValue() },
          startDate: { gte: params.fromDate },
          sale: { status: { not: SaleStatus.CANCELLED } },
        },
        orderBy: [{ startDate: 'asc' }, { id: 'asc' }],
        select: { id: true, saleId: true },
      });
    } catch (error) {
      return this.failure(error, 'Error buscando membresías posteriores', {
        entity: MEMBERSHIP_ENTITY,
        field: 'customerId',
        operation: 'read',
      });
    }

    return Result.ok<LaterChainedMembership | null, RepositoryError>(
      record === null ? null : { membershipId: record.id, saleId: record.saleId },
    );
  }

  // ==========================================================================
  // Helpers
  // ==========================================================================

  /** `where` común de `findAll` y `findPage`. Valida antes de consultar. */
  private buildWhere(
    filters: MembershipFilters,
  ): Result<Prisma.MembershipWhereInput, RepositoryError> {
    const where: Prisma.MembershipWhereInput = {};

    if (filters.customerId !== undefined) {
      const result = this.validateId(filters.customerId, 'customerId', 'read');
      if (result.isFailure()) {
        return Result.fail(result.getError());
      }
      where.customerId = result.getValue();
    }

    if (filters.saleId !== undefined) {
      const result = this.validateId(filters.saleId, 'saleId', 'read');
      if (result.isFailure()) {
        return Result.fail(result.getError());
      }
      where.saleId = result.getValue();
    }

    if (filters.status !== undefined) {
      const statusWhere = this.effectiveStatusWhere(
        filters.status,
        filters.today,
      );
      if (statusWhere.isFailure()) {
        return Result.fail(statusWhere.getError());
      }
      Object.assign(where, statusWhere.getValue());
    }

    // Nested under AND so they never overwrite the `status` / `endDate` keys
    // set by the effective-status filter.
    const dateConditions: Prisma.MembershipWhereInput[] = [];
    // Cancelling a sale only cancels memberships that are still running; one
    // that had already expired keeps EXPIRED, so the sale status is checked
    // too (`sale` is required on Membership).
    const notCancelled: Prisma.MembershipWhereInput = {
      status: { not: MembershipStatus.CANCELLED },
      sale: { status: { not: SaleStatus.CANCELLED } },
    };

    if (filters.activeOn !== undefined) {
      const activeOn = filters.activeOn;
      if (!(activeOn instanceof Date) || Number.isNaN(activeOn.getTime())) {
        return Result.fail(
          this.invalidFilterDate(
            'activeOn',
            'La fecha de vigencia no es válida',
          ),
        );
      }
      const day = toCalendarDate(activeOn);
      dateConditions.push({
        startDate: { lte: day },
        endDate: { gt: day },
        ...notCancelled,
      });
    }

    if (filters.endDateFrom !== undefined) {
      const endDateFrom = filters.endDateFrom;
      if (
        !(endDateFrom instanceof Date) ||
        Number.isNaN(endDateFrom.getTime())
      ) {
        return Result.fail(
          this.invalidFilterDate(
            'endDateFrom',
            'La fecha de vencimiento inicial no es válida',
          ),
        );
      }
      dateConditions.push({
        endDate: { gte: toCalendarDate(endDateFrom) },
        ...notCancelled,
      });
    }

    if (dateConditions.length > 0) {
      where.AND = dateConditions;
    }

    return Result.ok(where);
  }

  private effectiveStatusWhere(
    status: MembershipStatusEnum,
    today: Date | undefined,
  ): Result<Prisma.MembershipWhereInput, RepositoryError> {
    if (status === MembershipStatusEnum.CANCELLED) {
      return Result.ok({ status: MembershipStatus.CANCELLED });
    }

    if (!(today instanceof Date) || Number.isNaN(today.getTime())) {
      return Result.fail(this.invalidDate('read'));
    }

    if (status === MembershipStatusEnum.ACTIVE) {
      return Result.ok({
        status: MembershipStatus.ACTIVE,
        endDate: { gt: today },
      });
    }

    if (status === MembershipStatusEnum.EXPIRED) {
      return Result.ok({
        OR: [
          { status: MembershipStatus.EXPIRED },
          { status: MembershipStatus.ACTIVE, endDate: { lte: today } },
        ],
      });
    }

    return Result.fail(
      RepositoryError.validation('Estado de membresía no válido', {
        meta: {
          entity: MEMBERSHIP_ENTITY,
          field: 'status',
          operation: 'read',
        },
      }),
    );
  }

  /** `YYYY-MM-DD` de una fecha de calendario (00:00Z). */
  private validateCalendarDate(
    date: Date,
    operation: RepositoryOperation,
  ): Result<string, RepositoryError> {
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
      return Result.fail(this.invalidDate(operation));
    }

    return Result.ok(toCalendarDate(date).toISOString().slice(0, 10));
  }

  private invalidFilterDate(
    field: 'activeOn' | 'endDateFrom',
    message: string,
  ): RepositoryError {
    return RepositoryError.validation(message, {
      meta: { entity: MEMBERSHIP_ENTITY, field, operation: 'read' },
    });
  }

  private invalidDate(operation: RepositoryOperation): RepositoryError {
    return RepositoryError.validation('La fecha de referencia no es válida', {
      meta: { entity: MEMBERSHIP_ENTITY, field: 'today', operation },
    });
  }

  private validateId(
    id: unknown,
    field: IdField,
    operation: RepositoryOperation,
  ): Result<string, RepositoryError> {
    if (typeof id !== 'string' || id.trim().length === 0) {
      return Result.fail(
        RepositoryError.validation(`${ID_LABEL[field]} es obligatorio`, {
          meta: { entity: MEMBERSHIP_ENTITY, field, operation },
        }),
      );
    }

    const normalized = id.trim().toLowerCase();

    if (!UUID_PATTERN.test(normalized)) {
      return Result.fail(
        RepositoryError.validation(`${ID_LABEL[field]} no es un UUID válido`, {
          meta: { entity: MEMBERSHIP_ENTITY, field, operation },
        }),
      );
    }

    return Result.ok<string, RepositoryError>(normalized);
  }

  private toDomainResult(
    record: PrismaMembership,
    operation: RepositoryOperation,
  ): Result<DomainMembership, RepositoryError> {
    try {
      return Result.ok<DomainMembership, RepositoryError>(
        this.toDomain(record),
      );
    } catch (error) {
      return Result.fail<DomainMembership, RepositoryError>(
        RepositoryError.unknown(
          'Los datos almacenados de la membresía no son válidos',
          {
            cause: error,
            meta: { entity: MEMBERSHIP_ENTITY, operation },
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

  private toDomain(record: PrismaMembership): DomainMembership {
    const status = DOMAIN_STATUS[record.status];
    if (status === undefined) {
      throw new Error(
        `Estado de membresía desconocido: ${String(record.status)}`,
      );
    }

    return DomainMembership.fromPersistence({
      id: record.id,
      customerId: record.customerId,
      planId: record.planId,
      saleId: record.saleId,
      startDate: record.startDate,
      endDate: record.endDate,
      status,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    });
  }
}

function toCalendarDate(date: Date): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
}

const DOMAIN_STATUS: Record<MembershipStatus, MembershipStatusEnum> = {
  [MembershipStatus.ACTIVE]: MembershipStatusEnum.ACTIVE,
  [MembershipStatus.EXPIRED]: MembershipStatusEnum.EXPIRED,
  [MembershipStatus.CANCELLED]: MembershipStatusEnum.CANCELLED,
};

const PRISMA_STATUS: Record<MembershipStatusEnum, MembershipStatus> = {
  [MembershipStatusEnum.ACTIVE]: MembershipStatus.ACTIVE,
  [MembershipStatusEnum.EXPIRED]: MembershipStatus.EXPIRED,
  [MembershipStatusEnum.CANCELLED]: MembershipStatus.CANCELLED,
};
