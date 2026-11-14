import { Result } from 'src/shared/result';
import {
  PaymentMethodEnum,
  PaymentTypeEnum,
  Sale,
} from '../entities/sale.entity';
import { RepositoryError } from '../errors/repository.error';

export interface SaleFilters {
  cashRegisterId?: string;
  type?: PaymentTypeEnum;
  startDate?: Date;
  endDate?: Date;
}

/**
 * Línea de detalle de una venta, ya calculada por la aplicación con el precio
 * vigente en BD. `description` es un snapshot del nombre del producto.
 *
 * Por ahora solo hay líneas de producto: `SaleDetail.planId` queda sin usar
 * mientras el módulo de membresías siga deshabilitado.
 */
export interface SaleDetailDraft {
  productId: string;
  description: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
}

/** Pago recibido al registrar la venta. */
export interface SalePaymentDraft {
  cashRegisterId: string;
  userId: string;
  amount: number;
  method: PaymentMethodEnum;
}

export interface SaleRepository {
  create(sale: Sale): Promise<Result<Sale, RepositoryError>>;

  /**
   * Persiste la cabecera de la venta junto con sus líneas de detalle y sus
   * pagos en una sola escritura (create anidado). Debe ejecutarse dentro de la
   * transacción de la venta para que el descuento de stock y los movimientos
   * de inventario se confirmen o reviertan con ella.
   */
  register(
    sale: Sale,
    details: SaleDetailDraft[],
    payments: SalePaymentDraft[],
  ): Promise<Result<Sale, RepositoryError>>;

  update(sale: Sale): Promise<Result<Sale, RepositoryError>>;
  findById(saleId: string): Promise<Result<Sale | null, RepositoryError>>;
  findAll(filters?: SaleFilters): Promise<Result<Sale[], RepositoryError>>;
}
