import { z } from 'zod';

/**
 * Contrato de creación de ventas.
 *
 * El cliente NO envía `total` ni `pendingBalance`: el servidor los calcula con
 * el precio vigente de cada producto en la base de datos. Los esquemas no son
 * `strict`, así que cualquier `total`/`pendingBalance` que llegue se descarta
 * en silencio (compatibilidad con clientes antiguos) y nunca se usa.
 *
 * Solo se venden productos por ahora: las líneas de plan de membresía
 * (`SaleDetail.planId`) quedan fuera mientras ese módulo esté deshabilitado.
 */

const MAX_ITEMS = 100;
const MAX_ITEM_QUANTITY = 10_000;
const MAX_COP_AMOUNT = 99_999_999;

const PaymentMethodSchema = z.enum(['CASH', 'CARD', 'TRANSFER'], {
  message: 'El medio de pago debe ser CASH, CARD o TRANSFER',
});

const SaleItemSchema = z.object({
  productId: z.uuid({ message: 'El ID del producto debe ser un UUID' }),
  quantity: z
    .number('La cantidad debe ser un número')
    .int('La cantidad debe ser un número entero')
    .min(1, 'La cantidad debe ser al menos 1')
    .max(
      MAX_ITEM_QUANTITY,
      `La cantidad no puede superar ${MAX_ITEM_QUANTITY}`,
    ),
});

/**
 * Productos repetidos se RECHAZAN (no se fusionan): un mismo `productId` en
 * dos líneas suele ser un error del cliente y fusionarlo ocultaría el fallo.
 * El cliente debe enviar una sola línea con la cantidad total.
 */
const SaleItemsSchema = z
  .array(SaleItemSchema)
  .min(1, 'La venta debe tener al menos un producto')
  .max(MAX_ITEMS, `La venta no puede tener más de ${MAX_ITEMS} productos`)
  .refine(
    (items) =>
      new Set(items.map((item) => item.productId.toLowerCase())).size ===
      items.length,
    {
      message:
        'No se puede repetir un producto en la venta; envía una sola línea con la cantidad total',
    },
  );

const CashRegisterIdSchema = z.uuid({
  message: 'El ID de la caja debe ser un UUID',
});

const CustomerIdSchema = z.uuid({
  message: 'El ID del cliente debe ser un UUID',
});

/** `POST /sales/cash`: venta de contado, un único pago por el total. */
export const CreateCashSaleSchema = z.object({
  cashRegisterId: CashRegisterIdSchema,
  customerId: CustomerIdSchema.optional(),
  items: SaleItemsSchema,
  paymentMethod: PaymentMethodSchema,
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
      amount: z
        .number('El abono inicial debe ser un número')
        .int(
          'El abono inicial debe ser un número entero en pesos, sin centavos',
        )
        .positive('El abono inicial debe ser mayor que cero')
        .max(MAX_COP_AMOUNT, 'El abono inicial es demasiado alto'),
      method: PaymentMethodSchema,
    })
    .optional(),
});

export type CreateCashSaleRequestDto = z.infer<typeof CreateCashSaleSchema>;
export type CreateInstallmentsSaleRequestDto = z.infer<
  typeof CreateInstallmentsSaleSchema
>;
