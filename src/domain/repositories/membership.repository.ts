import { Result } from 'src/shared/result';
import { Membership } from '../entities/membership.entity';
import { MembershipStatusEnum } from '../enums/membership-status.enum';
import { RepositoryError } from '../errors/repository.error';
import { PageRequest, PageSlice } from './pagination';

export interface MembershipFilters {
  customerId?: string;
  saleId?: string;
  /**
   * Estado EFECTIVO a la fecha `today` (obligatoria si se filtra por estado):
   * - ACTIVE: `status = ACTIVE` y `endDate > today`.
   * - EXPIRED: `status = EXPIRED`, o `ACTIVE` con `endDate <= today` (aún sin
   *   marcar en BD).
   * - CANCELLED: `status = CANCELLED`.
   */
  status?: MembershipStatusEnum;
  today?: Date;
  /**
   * Calendar day (00:00Z): only memberships covering it, i.e.
   * `startDate <= activeOn AND endDate > activeOn` (`endDate` is exclusive),
   * excluding CANCELLED memberships and memberships whose sale is
   * CANCELLED. Combined with every other filter (AND).
   */
  activeOn?: Date;
  /**
   * Calendar day (00:00Z): only memberships with `endDate >= endDateFrom`
   * (`endDate` is exclusive), with the same exclusions as `activeOn`. It also
   * returns running and scheduled memberships, so the caller can tell which
   * expired ones were renewed.
   */
  endDateFrom?: Date;
}

/**
 * Las membresías solo se crean dentro de la transacción de una venta
 * (`registerSale`); no hay alta suelta.
 *
 * Fechas: `@db.Date`, representadas como `Date` a las 00:00Z. `endDate` es
 * exclusiva (la membresía cubre `[startDate, endDate)`).
 */
export interface MembershipRepository {
  create(membership: Membership): Promise<Result<Membership, RepositoryError>>;

  findById(id: string): Promise<Result<Membership | null, RepositoryError>>;

  /** Más reciente primero (`startDate` desc, `createdAt` desc). */
  findAll(
    filters?: MembershipFilters,
  ): Promise<Result<Membership[], RepositoryError>>;

  /**
   * Una página con los mismos filtros que `findAll`, ordenada por
   * `createdAt` desc, `id` desc (estable), y el total que cumple los filtros.
   * `count` y `findMany` son dos sentencias: en READ COMMITTED cada una ve
   * su propia instantánea, así que `total` puede desfasarse si se confirma
   * una fila entre ambas (aceptable para un listado).
   */
  findPage(
    filters: MembershipFilters,
    page: PageRequest,
  ): Promise<Result<PageSlice<Membership>, RepositoryError>>;

  /**
   * Marca EXPIRED, en UN solo `UPDATE`, las membresías `ACTIVE` con
   * `endDate <= today` (opcionalmente solo las de un cliente). Las filas que
   * otra transacción tenga bloqueadas se saltan (`SKIP LOCKED`): nunca espera
   * ni puede entrar en deadlock; la lectura mapea igualmente el estado
   * efectivo. Devuelve cuántas filas cambió.
   */
  expireOverdue(
    today: Date,
    customerId?: string,
  ): Promise<Result<number, RepositoryError>>;

  /**
   * Mayor `endDate` entre las membresías `ACTIVE` del cliente con
   * `endDate > today`. `null` si no tiene ninguna vigente o programada.
   */
  findLatestActiveEndDate(
    customerId: string,
    today: Date,
  ): Promise<Result<Date | null, RepositoryError>>;

  /**
   * Bloquea la fila del cliente (`SELECT ... FOR NO KEY UPDATE`) hasta el
   * commit/rollback. Debe llamarse DENTRO de la transacción de la venta y
   * ANTES de leer sus membresías: dos ventas de plan simultáneas para el
   * mismo cliente quedan serializadas y la segunda calcula su fecha de inicio
   * con la membresía ya creada por la primera. Devuelve `false` si el cliente
   * no existe.
   */
  lockCustomer(customerId: string): Promise<Result<boolean, RepositoryError>>;

  /**
   * Cancela, en UN solo `UPDATE`, las membresías creadas por la venta que
   * siguen vigentes o programadas: `status = ACTIVE` y `endDate > today`.
   * Las EXPIRED, las ya CANCELLED y las ACTIVE vencidas (`endDate <= today`,
   * EXPIRED efectivas aún sin marcar) no se tocan. Debe ejecutarse dentro de
   * la transacción de la anulación. Devuelve cuántas filas cambió.
   */
  cancelActiveBySaleId(
    saleId: string,
    today: Date,
  ): Promise<Result<number, RepositoryError>>;

  /**
   * Primera membresía (`startDate` asc, `id` asc) del cliente que esté
   * `ACTIVE`, pertenezca a OTRA venta (`saleId != excludeSaleId`) no anulada y
   * empiece en `fromDate` o después: una renovación encadenada detrás de una
   * membresía de `excludeSaleId` que termina en `fromDate`. `null` si no hay.
   * Para que sea fiable frente a ventas de plan simultáneas debe llamarse
   * DESPUÉS de `lockCustomer` en la misma transacción.
   */
  findLaterChained(params: {
    customerId: string;
    fromDate: Date;
    excludeSaleId: string;
  }): Promise<Result<LaterChainedMembership | null, RepositoryError>>;
}

export interface LaterChainedMembership {
  membershipId: string;
  saleId: string;
}
