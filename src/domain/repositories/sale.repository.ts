import { Result } from 'src/shared/result';
import {
  PaymentMethodEnum,
  PaymentTypeEnum,
  Sale,
  SaleStatusEnum,
} from '../entities/sale.entity';
import { RepositoryError } from '../errors/repository.error';
import { PageRequest, PageSlice } from './pagination';

export interface SaleFilters {
  cashRegisterId?: string;
  customerId?: string;
  type?: PaymentTypeEnum;
  status?: SaleStatusEnum;
  /** Consecutive number: matches at most one sale. */
  saleNumber?: number;
  startDate?: Date;
  endDate?: Date;
}

interface SaleDetailDraftBase {
  /** Snapshot del nombre del producto o del plan al momento de la venta. */
  description: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
}

/** Línea de producto: descuenta stock y genera movimiento de inventario. */
export interface ProductSaleDetailDraft extends SaleDetailDraftBase {
  productId: string;
  planId?: undefined;
}

/** Línea de plan de membresía: cantidad 1, no toca stock. */
export interface PlanSaleDetailDraft extends SaleDetailDraftBase {
  planId: string;
  productId?: undefined;
}

/**
 * Línea de detalle de una venta, ya calculada por la aplicación con el precio
 * vigente en BD. Cada línea es un producto O un plan (nunca ambos), igual que
 * `SaleDetail.productId` / `SaleDetail.planId` en el schema.
 */
export type SaleDetailDraft = ProductSaleDetailDraft | PlanSaleDetailDraft;

/** Pago recibido al registrar la venta. */
export interface SalePaymentDraft {
  cashRegisterId: string;
  userId: string;
  amount: number;
  method: PaymentMethodEnum;
}

export interface SaleRepository {
  /**
   * Persiste la cabecera de la venta junto con sus líneas de detalle y sus
   * pagos en una sola escritura (create anidado). Debe ejecutarse dentro de la
   * transacción de la venta para que el descuento de stock y los movimientos
   * de inventario se confirmen o reviertan con ella.
   *
   * `idempotencyKey` (UUID, optional) is stored in `sales.idempotency_key`
   * (UNIQUE): a second sale with the same key fails with `DUPLICATE`.
   */
  register(
    sale: Sale,
    details: SaleDetailDraft[],
    payments: SalePaymentDraft[],
    idempotencyKey?: string | null,
  ): Promise<Result<Sale, RepositoryError>>;

  /** Sale registered with this `Idempotency-Key`, or `null`. */
  findByIdempotencyKey(
    idempotencyKey: string,
  ): Promise<Result<Sale | null, RepositoryError>>;

  /**
   * Consecutive number of each sale, by sale id. Unknown ids are left out of
   * the map.
   */
  findSaleNumbers(
    saleIds: string[],
  ): Promise<Result<Map<string, number>, RepositoryError>>;

  update(sale: Sale): Promise<Result<Sale, RepositoryError>>;
  findById(saleId: string): Promise<Result<Sale | null, RepositoryError>>;
  findAll(filters?: SaleFilters): Promise<Result<Sale[], RepositoryError>>;

  /**
   * Una página de ventas que cumplen los filtros (`createdAt` desc, `id`
   * desc: orden estable) y el total. `count` y `findMany` son dos
   * sentencias: en READ COMMITTED cada una ve su propia instantánea, así que
   * `total` puede desfasarse si se confirma una venta entre ambas (aceptable
   * para un listado).
   */
  findPage(
    filters: SaleFilters,
    page: PageRequest,
  ): Promise<Result<PageSlice<Sale>, RepositoryError>>;
}
