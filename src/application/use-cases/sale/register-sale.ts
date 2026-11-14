import { ApplicationError } from 'src/application/errors/application.error';
import {
  fromDomainError,
  fromRepositoryError,
} from 'src/application/errors/error.mapper';
import { SaleErrorCode } from 'src/application/errors/sale-error-codes';
import { SaleMapper } from 'src/application/mappers/sale.mapper';
import { UnitOfWork } from 'src/application/shared/unit-of-work';
import {
  InventoryMovement,
  InventoryMovementTypeEnum,
} from 'src/domain/entities/inventory-movement.entity';
import {
  PaymentMethodEnum,
  PaymentTypeEnum,
  Sale,
  SaleStatusEnum,
} from 'src/domain/entities/sale.entity';
import {
  SaleDetailDraft,
  SalePaymentDraft,
} from 'src/domain/repositories/sale.repository';
import { MAX_COP_AMOUNT } from 'src/domain/value-objects/money.vo';
import { Result } from 'src/shared/result';
import { applyStockDelta } from '../inventory-movement/apply-stock-delta';
import { CreateSaleItemInput } from './dtos/create-sale.input';
import { CreateSaleOutput } from './dtos/create-sale.output';

/** Longitud de `SaleDetail.description` (VARCHAR(150)). */
const MAX_DESCRIPTION_LENGTH = 150;

/** Pago calculado a partir del total que fija el servidor. */
export interface ResolvedSalePayments {
  status: SaleStatusEnum;
  pendingBalance: number;
  payments: Array<{ amount: number; method: PaymentMethodEnum }>;
}

export interface RegisterSaleCommand {
  userId: string;
  cashRegisterId: string;
  customerId: string | null;
  paymentType: PaymentTypeEnum;
  items: CreateSaleItemInput[];
  /**
   * Decide pagos, saldo y estado con el total ya calculado. Puede LANZAR un
   * `ApplicationError` (p.ej. abono inicial >= total) para abortar la venta.
   */
  resolvePayments(total: number): ResolvedSalePayments;
}

/**
 * Registra una venta completa en UNA transacción:
 *
 * 1. Bloquea la caja con `FOR SHARE` (si no está OPEN -> CONFLICT). Esto
 *    impide vender en una caja cerrada y serializa la venta con el cierre.
 * 2. Carga cada producto (NOT_FOUND / inactivo -> CONFLICT) y calcula
 *    `unitPrice`, `subtotal` y `total` con el precio de la BD. Cualquier total
 *    enviado por el cliente se ignora.
 * 3. Valida rango del total y pagos ANTES de la primera escritura.
 * 4. Descuenta stock (UPDATE condicionado) en orden de `productId`, para que
 *    ventas concurrentes con productos en común tomen los bloqueos en el mismo
 *    orden y no hagan deadlock.
 * 5. Crea Sale + SaleDetail + Payment(s) y un movimiento SALE (cantidad
 *    negativa, con `saleId`) por línea.
 *
 * Todo fallo LANZA dentro de `unitOfWork.execute`, de modo que se hace
 * rollback completo (el UnitOfWork solo revierte si el callback lanza).
 */
export async function registerSale(
  unitOfWork: UnitOfWork,
  command: RegisterSaleCommand,
): Promise<Result<CreateSaleOutput, ApplicationError>> {
  const transactionResult = await unitOfWork.execute(
    async ({
      userRepository,
      customerRepository,
      cashRegisterRepository,
      productRepository,
      saleRepository,
      inventoryMovementRepository,
    }) => {
      // --- Usuario autenticado --------------------------------------------
      const userResult = await userRepository.findById(command.userId);
      if (userResult.isFailure()) {
        throw fromRepositoryError(userResult.getError());
      }
      const user = userResult.getValue();
      if (user === null || user === undefined) {
        throw ApplicationError.notFound('Usuario no encontrado');
      }

      // --- Caja: bloqueo compartido mientras dure la venta -----------------
      const lockResult = await cashRegisterRepository.lockOpenForSale(
        command.cashRegisterId,
      );
      if (lockResult.isFailure()) {
        throw fromRepositoryError(lockResult.getError());
      }
      if (!lockResult.getValue()) {
        throw ApplicationError.conflict(
          'La caja está cerrada o no existe',
          SaleErrorCode.CASH_REGISTER_NOT_OPEN,
        );
      }

      // --- Cliente ---------------------------------------------------------
      if (command.customerId !== null) {
        const customerResult = await customerRepository.findById(
          command.customerId,
        );
        if (customerResult.isFailure()) {
          throw fromRepositoryError(customerResult.getError());
        }
        const customer = customerResult.getValue();
        if (customer === null || customer === undefined) {
          throw ApplicationError.notFound('Cliente no encontrado');
        }
      }

      // --- Líneas: precio y nombre salen de la BD -------------------------
      const items = normalizeItems(command.items);
      const details: SaleDetailDraft[] = [];

      for (const item of items) {
        const productResult = await productRepository.findById(item.productId);
        if (productResult.isFailure()) {
          throw fromRepositoryError(productResult.getError());
        }
        const product = productResult.getValue();
        if (product === null || product === undefined) {
          throw ApplicationError.notFound(
            'Producto no encontrado',
            SaleErrorCode.PRODUCT_NOT_FOUND,
            { productId: item.productId },
          );
        }
        if (!product.isActive) {
          throw ApplicationError.conflict(
            `El producto "${product.name}" está inactivo y no se puede vender`,
            SaleErrorCode.PRODUCT_INACTIVE,
            { productId: product.id },
          );
        }

        const unitPrice = product.price;
        details.push({
          productId: product.id,
          description: truncate(product.name, MAX_DESCRIPTION_LENGTH),
          quantity: item.quantity,
          unitPrice,
          subtotal: unitPrice * item.quantity,
        });
      }

      // `price * quantity` puede superar int4: se valida ANTES de escribir.
      const total = details.reduce((sum, detail) => sum + detail.subtotal, 0);
      if (
        !Number.isSafeInteger(total) ||
        total <= 0 ||
        total > MAX_COP_AMOUNT ||
        details.some((detail) => detail.subtotal > MAX_COP_AMOUNT)
      ) {
        throw ApplicationError.validation(
          `El total de la venta debe estar entre 1 y ${MAX_COP_AMOUNT} pesos`,
          SaleErrorCode.TOTAL_OUT_OF_RANGE,
          { total },
        );
      }

      const resolved = command.resolvePayments(total);

      const saleResult = Sale.create({
        cashRegisterId: command.cashRegisterId,
        userId: user.id,
        customerId: command.customerId,
        paymentType: command.paymentType,
        total,
        pendingBalance: resolved.pendingBalance,
        status: resolved.status,
      });
      if (saleResult.isFailure()) {
        throw fromDomainError(saleResult.getError());
      }
      const sale = saleResult.getValue();

      const payments: SalePaymentDraft[] = resolved.payments.map(
        (payment) => ({
          cashRegisterId: sale.cashRegisterId,
          userId: user.id,
          amount: payment.amount,
          method: payment.method,
        }),
      );

      // --- Escrituras ------------------------------------------------------
      // Stock primero, en orden de productId (orden de bloqueo estable).
      for (const detail of details) {
        await applyStockDelta(
          productRepository,
          detail.productId,
          -detail.quantity,
        );
      }

      const savedResult = await saleRepository.register(
        sale,
        details,
        payments,
      );
      if (savedResult.isFailure()) {
        throw fromRepositoryError(savedResult.getError());
      }
      const saved = savedResult.getValue();

      for (const detail of details) {
        const movementResult = InventoryMovement.create({
          productId: detail.productId,
          userId: user.id,
          saleId: saved.id,
          type: InventoryMovementTypeEnum.SALE,
          quantity: -detail.quantity,
        });
        if (movementResult.isFailure()) {
          throw fromDomainError(movementResult.getError());
        }

        const movementSaved = await inventoryMovementRepository.create(
          movementResult.getValue(),
        );
        if (movementSaved.isFailure()) {
          throw fromRepositoryError(movementSaved.getError());
        }
      }

      return SaleMapper.toResponseDTO(saved, details, payments);
    },
  );

  if (transactionResult.isFailure()) {
    const error = transactionResult.getError();

    return Result.fail(
      error instanceof ApplicationError
        ? error
        : ApplicationError.internal(
            'No se pudo registrar la venta',
            SaleErrorCode.CREATE_FAILED,
            error,
          ),
    );
  }

  return Result.ok(transactionResult.getValue());
}

/**
 * Normaliza ids, rechaza productos repetidos (defensa en profundidad: el
 * esquema HTTP ya los rechaza) y ordena por `productId`.
 */
function normalizeItems(items: CreateSaleItemInput[]): CreateSaleItemInput[] {
  if (!Array.isArray(items) || items.length === 0) {
    throw ApplicationError.validation('La venta debe tener al menos un producto');
  }

  const normalized = items.map((item) => ({
    productId: String(item.productId).trim().toLowerCase(),
    quantity: item.quantity,
  }));

  const ids = new Set(normalized.map((item) => item.productId));
  if (ids.size !== normalized.length) {
    throw ApplicationError.validation(
      'No se puede repetir un producto en la venta',
    );
  }

  for (const item of normalized) {
    if (!Number.isInteger(item.quantity) || item.quantity < 1) {
      throw ApplicationError.validation(
        'La cantidad de cada producto debe ser un entero mayor que cero',
      );
    }
  }

  return normalized.sort((a, b) =>
    a.productId < b.productId ? -1 : a.productId > b.productId ? 1 : 0,
  );
}

/** Recorta por puntos de código (PostgreSQL cuenta caracteres, no UTF-16). */
function truncate(value: string, max: number): string {
  const chars = Array.from(value);
  return chars.length <= max ? value : chars.slice(0, max).join('');
}
