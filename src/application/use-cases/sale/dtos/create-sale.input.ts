import { PaymentMethodEnum } from 'src/domain/entities/sale.entity';

/** Línea de producto: descuenta stock. */
export interface CreateSaleProductItemInput {
  productId: string;
  quantity: number;
  planId?: undefined;
}

/**
 * Línea de plan de membresía: la cantidad es siempre 1 (si llega, debe ser 1).
 * Crea una membresía para el cliente de la venta.
 */
export interface CreateSalePlanItemInput {
  planId: string;
  quantity?: 1;
  productId?: undefined;
}

/** Cada línea es un producto O un plan, nunca ambos. */
export type CreateSaleItemInput =
  CreateSaleProductItemInput | CreateSalePlanItemInput;

type PaymentMethodInput = PaymentMethodEnum | `${PaymentMethodEnum}`;

interface CreateSaleBaseInput {
  cashRegisterId: string;
  items: CreateSaleItemInput[];
  /**
   * `Idempotency-Key` header (UUID, lower case). Retrying with the same key
   * returns the sale already registered instead of creating a new one.
   */
  idempotencyKey?: string;
}

/**
 * Venta de contado: un único pago por el total calculado en el servidor.
 * `customerId` es opcional salvo que la venta incluya un plan.
 */
export interface CreateCashSaleInput extends CreateSaleBaseInput {
  customerId?: string;
  paymentMethod: PaymentMethodInput;
}

/** Venta a plazos: cliente obligatorio y abono inicial opcional (< total). */
export interface CreateInstallmentsSaleInput extends CreateSaleBaseInput {
  customerId: string;
  initialPayment?: {
    amount: number;
    method: PaymentMethodInput;
  };
}
