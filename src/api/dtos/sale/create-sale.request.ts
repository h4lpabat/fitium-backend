import { PaymentMethodEnum } from 'src/domain/entities/sale.entity';
import { PAYMENT_METHOD_NOT_ACCEPTED_MESSAGE } from 'src/domain/errors/payment.errors';
import { z } from 'zod';
import { MAX_COP_AMOUNT } from '../shared/validation.constants';

/**
 * Contrato de creación de ventas.
 *
 * El cliente NO envía `total` ni `pendingBalance`: el servidor los calcula con
 * el precio vigente de cada producto en la base de datos. Los esquemas no son
 * `strict`, así que cualquier `total`/`pendingBalance` que llegue se descarta
 * en silencio (compatibilidad con clientes antiguos) y nunca se usa.
 *
 * Cada línea es un producto `{ productId, quantity }` O un plan de membresía
 * `{ planId }` (cantidad siempre 1). Una venta con plan exige `customerId`
 * (también de contado) y admite como máximo una línea de plan.
 */

const MAX_ITEMS = 100;
const MAX_ITEM_QUANTITY = 10_000;
const MAX_PLAN_LINES = 1;

const PaymentMethodSchema = z.enum(
  [PaymentMethodEnum.CASH, PaymentMethodEnum.TRANSFER],
  { message: PAYMENT_METHOD_NOT_ACCEPTED_MESSAGE },
);

const ProductQuantitySchema = z
  .number({ message: 'La cantidad debe ser un número' })
  .int('La cantidad debe ser un número entero')
  .min(1, 'La cantidad debe ser al menos 1')
  .max(MAX_ITEM_QUANTITY, `La cantidad no puede superar ${MAX_ITEM_QUANTITY}`);

/**
 * Un solo objeto (no `z.union`) para poder exigir producto XOR plan: con una
 * unión de objetos no estrictos, `{ productId, planId }` pasaría como línea de
 * producto y el `planId` se descartaría en silencio. Otras claves extra se
 * siguen descartando (compatibilidad con clientes que envían `price`, etc.).
 */
const SaleItemSchema = z
  .object({
    productId: z
      .uuid({ message: 'El ID del producto debe ser un UUID' })
      .optional(),
    planId: z.uuid({ message: 'El ID del plan debe ser un UUID' }).optional(),
    quantity: z.unknown().optional(),
  })
  .superRefine((item, ctx) => {
    const hasProduct = item.productId !== undefined;
    const hasPlan = item.planId !== undefined;

    if (hasProduct === hasPlan) {
      ctx.addIssue({
        code: 'custom',
        message:
          'Cada línea debe indicar un producto (productId) o un plan (planId), no ambos',
      });
      return;
    }

    if (hasProduct) {
      const quantity = ProductQuantitySchema.safeParse(item.quantity);
      if (!quantity.success) {
        ctx.addIssue({
          code: 'custom',
          path: ['quantity'],
          message: quantity.error.issues[0]?.message ?? 'Cantidad inválida',
        });
      }
      return;
    }

    if (item.quantity !== undefined && item.quantity !== 1) {
      ctx.addIssue({
        code: 'custom',
        path: ['quantity'],
        message: 'La cantidad de un plan de membresía es siempre 1',
      });
    }
  })
  .transform((item) =>
    item.productId !== undefined
      ? { productId: item.productId, quantity: item.quantity as number }
      : { planId: item.planId as string, quantity: 1 as const },
  );

/**
 * Productos repetidos se RECHAZAN (no se fusionan): un mismo `productId` en
 * dos líneas suele ser un error del cliente y fusionarlo ocultaría el fallo.
 * El cliente debe enviar una sola línea con la cantidad total.
 */
const SaleItemsSchema = z
  .array(SaleItemSchema, {
    message: 'Las líneas de la venta deben enviarse en una lista',
  })
  .min(1, 'La venta debe tener al menos una línea')
  .max(MAX_ITEMS, `La venta no puede tener más de ${MAX_ITEMS} líneas`)
  .superRefine((items, ctx) => {
    const productIds = items.flatMap((item) =>
      'productId' in item ? [item.productId.toLowerCase()] : [],
    );
    if (new Set(productIds).size !== productIds.length) {
      ctx.addIssue({
        code: 'custom',
        message:
          'No se puede repetir un producto en la venta; envía una sola línea con la cantidad total',
      });
    }

    const planLines = items.filter((item) => 'planId' in item).length;
    if (planLines > MAX_PLAN_LINES) {
      ctx.addIssue({
        code: 'custom',
        message: 'Solo se puede vender un plan de membresía por venta',
      });
    }
  });

const hasPlanLine = (items: Array<Record<string, unknown>>) =>
  items.some((item) => 'planId' in item);

const CashRegisterIdSchema = z.uuid({
  message: 'El ID de la caja debe ser un UUID',
});

const CustomerIdSchema = z.uuid({
  message: 'El ID del cliente debe ser un UUID',
});

const InitialPaymentAmountSchema = z
  .number({ message: 'El abono inicial debe ser un número' })
  .int('El abono inicial debe ser un número entero en pesos, sin centavos')
  .positive('El abono inicial debe ser mayor que cero')
  .max(MAX_COP_AMOUNT, 'El abono inicial es demasiado alto');

/**
 * `POST /sales/cash`: venta de contado, un único pago por el total. El
 * cliente es opcional salvo que la venta incluya un plan.
 */
export const CreateCashSaleSchema = z
  .object({
    cashRegisterId: CashRegisterIdSchema,
    customerId: CustomerIdSchema.optional(),
    items: SaleItemsSchema,
    paymentMethod: PaymentMethodSchema,
  })
  .refine((data) => data.customerId !== undefined || !hasPlanLine(data.items), {
    message: 'Una venta con plan de membresía requiere un cliente (customerId)',
    path: ['customerId'],
  });

/**
 * `POST /sales/installments`: venta a plazos. El cliente es obligatorio y el
 * abono inicial es opcional; si se envía debe ser menor que el total (eso se
 * valida en el caso de uso, porque el total lo calcula el servidor).
 */
export const CreateInstallmentsSaleSchema = z.object({
  cashRegisterId: CashRegisterIdSchema,
  customerId: CustomerIdSchema,
  items: SaleItemsSchema,
  initialPayment: z
    .object({
      amount: InitialPaymentAmountSchema,
      method: PaymentMethodSchema,
    })
    .optional(),
});

export type CreateCashSaleRequestDto = z.infer<typeof CreateCashSaleSchema>;

export type CreateInstallmentsSaleRequestDto = z.infer<
  typeof CreateInstallmentsSaleSchema
>;
