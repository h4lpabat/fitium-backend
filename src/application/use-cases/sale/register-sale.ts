import { ApplicationError } from 'src/application/errors/application.error';
import { AuthErrorCode } from 'src/application/errors/error-codes';
import {
  fromDomainError,
  fromRepositoryError,
} from 'src/application/errors/error.mapper';
import { SaleErrorCode } from 'src/application/errors/sale-error-codes';
import { MembershipMapper } from 'src/application/mappers/membership.mapper';
import { SaleMapper } from 'src/application/mappers/sale.mapper';
import { AppLogger, LogData } from 'src/application/shared/app-logger';
import {
  UnitOfWork,
  UnitOfWorkRepositories,
} from 'src/application/shared/unit-of-work';
import {
  InventoryMovement,
  InventoryMovementTypeEnum,
} from 'src/domain/entities/inventory-movement.entity';
import { MembershipPlan } from 'src/domain/entities/membership-plan.entity';
import { Payment } from 'src/domain/entities/payment.entity';
import { Membership } from 'src/domain/entities/membership.entity';
import {
  PaymentMethodEnum,
  PaymentTypeEnum,
  Sale,
  SaleStatusEnum,
} from 'src/domain/entities/sale.entity';
import {
  PlanSaleDetailDraft,
  ProductSaleDetailDraft,
  SaleDetailDraft,
  SalePaymentDraft,
} from 'src/domain/repositories/sale.repository';
import { MAX_COP_AMOUNT } from 'src/domain/value-objects/money.vo';
import { bogotaToday } from 'src/shared/bogota-date';
import { UUID_PATTERN } from 'src/shared/constants';
import { Result } from 'src/shared/result';
import { applyStockDelta } from '../inventory-movement/apply-stock-delta';
import { MembershipOutput } from '../membership/dtos/membership.output';
import { CreateSaleItemInput } from './dtos/create-sale.input';
import { CreateSaleOutput } from './dtos/create-sale.output';
import { logSafely } from 'src/application/shared/log-safely';
import { findSaleReplay, SaleRequestFingerprint } from './sale-idempotency';

/** Longitud de `SaleDetail.description` (VARCHAR(150)). */
const MAX_DESCRIPTION_LENGTH = 150;

/** Máximo de líneas de plan por venta (decisión de producto). */
const MAX_PLAN_LINES = 1;

/** Pago calculado a partir del total que fija el servidor. */
export interface ResolvedSalePayments {
  status: SaleStatusEnum;
  pendingBalance: number;
  payments: Array<{ amount: number; method: PaymentMethodEnum }>;
}

export interface RegisterSaleCommand {
  /** Instante de la venta; fija el "hoy" (Bogotá) de las membresías. */
  now: Date;
  userId: string;
  cashRegisterId: string;
  customerId: string | null;
  paymentType: PaymentTypeEnum;
  items: CreateSaleItemInput[];
  /**
   * `Idempotency-Key` (UUID, lower case) or `null`. With a key, a retry of
   * the same request returns the stored sale instead of registering another.
   */
  idempotencyKey?: string | null;
  /** Payment sent with the request, compared on an idempotent replay. */
  requestedSalePayment: SaleRequestFingerprint['salePayment'];
  /**
   * Decide pagos, saldo y estado con el total ya calculado. Puede LANZAR un
   * `ApplicationError` (p.ej. abono inicial >= total) para abortar la venta.
   */
  resolvePayments(total: number): ResolvedSalePayments;
}

interface NormalizedItems {
  /** Ordenados por `productId` (orden de bloqueo estable). */
  products: Array<{ productId: string; quantity: number }>;
  plans: Array<{ planId: string }>;
}

/**
 * Registra una venta completa en UNA transacción.
 *
 * Antes de la transacción: valida las líneas (producto XOR plan, sin
 * repetidos, máximo un plan) y que una venta con plan traiga cliente.
 *
 * Orden de lecturas/bloqueos dentro de la transacción (importante para la
 * concurrencia; debe ser el mismo en todos los flujos):
 * 1. Usuario autenticado: debe existir y estar activo (sin bloqueo).
 * 2. Caja: `FOR SHARE` (si no está OPEN -> CONFLICT). Serializa con el cierre.
 * 3. Cliente: si hay línea de plan, `FOR NO KEY UPDATE` sobre su fila
 *    (serializa dos ventas de plan del mismo cliente) y luego se lee (existe,
 *    activo). Sin plan solo se lee.
 * 4. Planes (precio/nombre/duración de la BD; inactivo -> CONFLICT).
 * 5. Membresías del cliente: `expireOverdue(hoy, cliente)` y mayor `endDate`
 *    ACTIVE vigente -> fecha de inicio de la nueva (renovación encadenada) u
 *    hoy en Bogotá.
 * 6. Productos (precio de la BD; inexistente -> NOT_FOUND, inactivo ->
 *    CONFLICT). Total = productos + planes; se valida rango y pagos ANTES de
 *    la primera escritura.
 * 7. Escrituras: stock en orden de `productId` (solo productos), venta +
 *    detalle + pagos, un movimiento SALE por línea de producto, y una
 *    membresía ACTIVE (con `saleId`) por línea de plan.
 *
 * Todo fallo LANZA dentro de `unitOfWork.execute`, de modo que se hace
 * rollback completo (el UnitOfWork solo revierte si el callback lanza).
 *
 * Idempotency (`command.idempotencyKey`):
 * 0. Before any lock, the sale stored under the key is looked up: same user
 *    and payload -> its creation response is returned with no writes;
 *    otherwise 409 `IDEMPOTENCY_KEY_REUSED`.
 * 8. The key is written with the sale (UNIQUE index). If a concurrent request
 *    with the same key commits first, this transaction fails (P2002 on the
 *    key, or a business error such as stock taken by the winner), is rolled
 *    back, and the stored sale is re-read in a new transaction and returned.
 */
export async function registerSale(
  unitOfWork: UnitOfWork,
  logger: AppLogger,
  command: RegisterSaleCommand,
): Promise<Result<CreateSaleOutput, ApplicationError>> {
  let items: NormalizedItems;
  try {
    items = normalizeItems(command.items);
  } catch (error) {
    return Result.fail(error as ApplicationError);
  }

  if (items.plans.length > 0 && command.customerId === null) {
    return Result.fail(
      ApplicationError.validation(
        'Una venta con plan de membresía requiere un cliente (customerId)',
        SaleErrorCode.CUSTOMER_REQUIRED_FOR_PLAN,
      ),
    );
  }

  const today = bogotaToday(command.now);
  const idempotencyKey = command.idempotencyKey ?? null;
  const fingerprint: SaleRequestFingerprint = {
    userId: command.userId,
    cashRegisterId: command.cashRegisterId,
    customerId: command.customerId,
    paymentType: command.paymentType,
    products: items.products,
    plans: items.plans,
    salePayment: command.requestedSalePayment,
  };

  const transactionResult = await unitOfWork.execute(async (repos) => {
    // --- 0. Idempotent replay (reads only, before any lock) ---------------
    if (idempotencyKey !== null) {
      const replay = await findSaleReplay(
        repos,
        idempotencyKey,
        fingerprint,
        today,
      );
      if (replay !== null) {
        return { sale: replay, replayed: true };
      }
    }

    const {
      userRepository,
      cashRegisterRepository,
      productRepository,
      saleRepository,
      inventoryMovementRepository,
      membershipRepository,
    } = repos;

    // --- 1. Usuario autenticado ------------------------------------------
    const userResult = await userRepository.findById(command.userId);
    if (userResult.isFailure()) {
      throw fromRepositoryError(userResult.getError());
    }
    const user = userResult.getValue();
    if (user === null || user === undefined || user.id === null) {
      throw ApplicationError.notFound(
        'Usuario no encontrado',
        SaleErrorCode.USER_NOT_FOUND,
      );
    }
    if (!user.isActive) {
      throw ApplicationError.forbidden(
        'La cuenta está desactivada',
        AuthErrorCode.INACTIVE_ACCOUNT,
      );
    }

    // --- 2. Caja: bloqueo compartido mientras dure la venta ---------------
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

    // --- 3. Cliente (bloqueado si la venta incluye un plan) ---------------
    const customerId = await loadCustomer(
      repos,
      command.customerId,
      items.plans.length > 0,
    );

    // --- 4. Planes ---------------------------------------------------------
    const plans: MembershipPlan[] = [];
    for (const item of items.plans) {
      plans.push(await loadPlan(repos, item.planId));
    }

    // --- 5. Fecha de inicio de la membresía (renovación) -------------------
    let membershipStart: Date | null = null;
    if (plans.length > 0) {
      membershipStart = await resolveMembershipStart(
        repos,
        customerId as string,
        today,
      );
    }

    // --- 6. Productos: precio y nombre salen de la BD ---------------------
    const productDetails: ProductSaleDetailDraft[] = [];
    for (const item of items.products) {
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
      productDetails.push({
        productId: product.id,
        description: truncate(product.name, MAX_DESCRIPTION_LENGTH),
        quantity: item.quantity,
        unitPrice,
        subtotal: unitPrice * item.quantity,
      });
    }

    const planDetails: PlanSaleDetailDraft[] = plans.map((plan) => ({
      planId: plan.id as string,
      description: truncate(plan.name, MAX_DESCRIPTION_LENGTH),
      quantity: 1,
      unitPrice: plan.price,
      subtotal: plan.price,
    }));

    const details: SaleDetailDraft[] = [...productDetails, ...planDetails];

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
      customerId,
      paymentType: command.paymentType,
      total,
      pendingBalance: resolved.pendingBalance,
      status: resolved.status,
    });
    if (saleResult.isFailure()) {
      throw fromDomainError(saleResult.getError());
    }
    const sale = saleResult.getValue();

    // Domain rule for new payments (CASH | TRANSFER), checked before any write.
    for (const payment of resolved.payments) {
      const methodResult = Payment.validateNewPaymentMethod(payment.method);
      if (methodResult.isFailure()) {
        throw fromDomainError(methodResult.getError());
      }
    }

    const payments: SalePaymentDraft[] = resolved.payments.map((payment) => ({
      cashRegisterId: sale.cashRegisterId,
      userId: user.id,
      amount: payment.amount,
      method: payment.method,
    }));

    // --- 7. Escrituras ----------------------------------------------------
    // Stock primero, en orden de productId (orden de bloqueo estable). Las
    // líneas de plan no tocan stock.
    for (const detail of productDetails) {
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
      idempotencyKey,
    );
    if (savedResult.isFailure()) {
      throw fromRepositoryError(savedResult.getError());
    }
    const saved = savedResult.getValue();

    for (const detail of productDetails) {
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

    // Máximo un plan por venta, así que no hay encadenado dentro de la venta.
    const memberships: MembershipOutput[] = [];
    for (const plan of plans) {
      const membershipResult = Membership.create({
        customerId: customerId as string,
        planId: plan.id as string,
        saleId: saved.id as string,
        startDate: membershipStart as Date,
        durationDays: plan.durationDays,
        durationMonths: plan.durationMonths,
      });
      if (membershipResult.isFailure()) {
        throw fromDomainError(membershipResult.getError());
      }

      const membershipSaved = await membershipRepository.create(
        membershipResult.getValue(),
      );
      if (membershipSaved.isFailure()) {
        throw fromRepositoryError(membershipSaved.getError());
      }
      memberships.push(
        MembershipMapper.toResponseDTO(membershipSaved.getValue(), today),
      );
    }

    return {
      sale: SaleMapper.toResponseDTO(saved, details, payments, memberships),
      replayed: false,
    };
  });

  if (transactionResult.isFailure()) {
    const raw = transactionResult.getError();
    const error =
      raw instanceof ApplicationError
        ? raw
        : ApplicationError.internal(
            'No se pudo registrar la venta',
            SaleErrorCode.CREATE_FAILED,
            raw,
          );

    // Lost race against a concurrent request with the same key: our
    // transaction was rolled back; return the sale the winner stored.
    if (
      idempotencyKey !== null &&
      error.code !== SaleErrorCode.IDEMPOTENCY_KEY_REUSED
    ) {
      const replayResult = await unitOfWork.execute((repos) =>
        findSaleReplay(repos, idempotencyKey, fingerprint, today),
      );
      if (replayResult.isSuccess() && replayResult.getValue() !== null) {
        const replayed = replayResult.getValue() as CreateSaleOutput;
        logReplay(logger, replayed);
        return Result.ok(replayed);
      }
      const replayError = replayResult.isFailure()
        ? replayResult.getError()
        : null;
      if (
        replayError instanceof ApplicationError &&
        replayError.code === SaleErrorCode.IDEMPOTENCY_KEY_REUSED
      ) {
        return Result.fail(replayError);
      }
    }

    // Solo fallos de infraestructura: los rechazos de negocio (caja
    // cerrada, stock, producto/plan inactivo...) ya salen en el access log.
    if (error.kind === 'INFRASTRUCTURE' || error.kind === 'INTERNAL') {
      logSafely(logger, 'warn', 'sale.register.failed', () => ({
        paymentType: command.paymentType,
        cashRegisterId: command.cashRegisterId,
        customerId: command.customerId,
        itemCount: command.items.length,
        code: error.code,
      }));
    }

    return Result.fail(error);
  }

  // Después del commit: un rollback nunca registra "venta registrada".
  const { sale, replayed } = transactionResult.getValue();
  if (replayed) {
    logReplay(logger, sale);
    return Result.ok(sale);
  }
  logSafely(logger, 'info', 'sale.registered', () =>
    saleRegisteredLogData(sale),
  );

  return Result.ok(sale);
}

function logReplay(logger: AppLogger, sale: CreateSaleOutput): void {
  logSafely(logger, 'info', 'sale.idempotent_replay', () => ({
    saleId: sale.id,
    paymentType: sale.paymentType,
    cashRegisterId: sale.cashRegisterId,
  }));
}

/** Datos de `sale.registered`: ids, importes y conteos (sin datos personales). */
function saleRegisteredLogData(sale: CreateSaleOutput): LogData {
  const productLineCount = sale.items.filter(
    (item) => item.productId !== null,
  ).length;

  return {
    saleId: sale.id,
    paymentType: sale.paymentType,
    status: sale.status,
    total: sale.total,
    paidAmount: sale.payments.reduce((sum, payment) => sum + payment.amount, 0),
    pendingBalance: sale.pendingBalance,
    // Contado: un pago; a plazos: el abono inicial o ninguno.
    paymentMethod: sale.payments[0]?.method ?? null,
    cashRegisterId: sale.cashRegisterId,
    customerId: sale.customerId,
    itemCount: sale.items.length,
    productLineCount,
    membershipPlanLineCount: sale.items.length - productLineCount,
    memberships: sale.memberships.map((membership) => ({
      membershipId: membership.id,
      planId: membership.planId,
      startDate: membership.startDate,
      endDate: membership.endDate,
      // Una membresía recién creada que no cubre hoy empieza en el futuro:
      // es una renovación encadenada a la vigente del cliente.
      chainedRenewal: !membership.isCurrent,
    })),
  };
}

/**
 * Bloquea (si `lock`) y lee el cliente. Devuelve su id normalizado o `null`
 * si la venta no tiene cliente.
 */
async function loadCustomer(
  { customerRepository, membershipRepository }: UnitOfWorkRepositories,
  rawCustomerId: string | null,
  lock: boolean,
): Promise<string | null> {
  if (rawCustomerId === null) {
    return null;
  }
  const customerId = rawCustomerId.trim().toLowerCase();

  if (lock) {
    const lockResult = await membershipRepository.lockCustomer(customerId);
    if (lockResult.isFailure()) {
      throw fromRepositoryError(lockResult.getError());
    }
    if (!lockResult.getValue()) {
      throw customerNotFound();
    }
  }

  const customerResult = await customerRepository.findById(customerId);
  if (customerResult.isFailure()) {
    throw fromRepositoryError(customerResult.getError());
  }
  const customer = customerResult.getValue();
  if (customer === null || customer === undefined) {
    throw customerNotFound();
  }
  if (!customer.isActive) {
    throw ApplicationError.conflict(
      'El cliente está inactivo y no se le puede vender',
      SaleErrorCode.CUSTOMER_INACTIVE,
      { customerId },
    );
  }

  return customerId;
}

function customerNotFound(): ApplicationError {
  return ApplicationError.notFound(
    'Cliente no encontrado',
    SaleErrorCode.CUSTOMER_NOT_FOUND,
  );
}

async function loadPlan(
  { membershipPlanRepository }: UnitOfWorkRepositories,
  planId: string,
): Promise<MembershipPlan> {
  const planResult = await membershipPlanRepository.findById(planId);
  if (planResult.isFailure()) {
    throw fromRepositoryError(planResult.getError());
  }
  // `findById` devuelve null si no existe (su tipo no lo refleja).
  const plan = planResult.getValue() as MembershipPlan | null;
  if (plan === null || plan === undefined || plan.id === null) {
    throw ApplicationError.notFound(
      'Plan de membresía no encontrado',
      SaleErrorCode.PLAN_NOT_FOUND,
      { planId },
    );
  }
  if (!plan.isActive) {
    throw ApplicationError.conflict(
      `El plan "${plan.name}" está inactivo y no se puede vender`,
      SaleErrorCode.PLAN_INACTIVE,
      { planId: plan.id },
    );
  }

  return plan;
}

/**
 * Expira las vencidas del cliente y devuelve la fecha de inicio de la nueva
 * membresía: el mayor `endDate` (exclusivo) de sus ACTIVE vigentes, o hoy.
 * Requiere el cliente ya bloqueado.
 */
async function resolveMembershipStart(
  { membershipRepository }: UnitOfWorkRepositories,
  customerId: string,
  today: Date,
): Promise<Date> {
  const expireResult = await membershipRepository.expireOverdue(
    today,
    customerId,
  );
  if (expireResult.isFailure()) {
    throw fromRepositoryError(expireResult.getError());
  }

  const latestResult = await membershipRepository.findLatestActiveEndDate(
    customerId,
    today,
  );
  if (latestResult.isFailure()) {
    throw fromRepositoryError(latestResult.getError());
  }
  const latest = latestResult.getValue();

  return latest !== null &&
    latest !== undefined &&
    latest.getTime() > today.getTime()
    ? latest
    : today;
}

/**
 * Separa líneas de producto y de plan, normaliza ids y valida (defensa en
 * profundidad: el esquema HTTP ya lo rechaza):
 * - cada línea es producto XOR plan;
 * - productos: cantidad entera >= 1, sin repetidos;
 * - planes: cantidad 1 (u omitida), máximo `MAX_PLAN_LINES`.
 * Lanza `ApplicationError` VALIDATION con `SALE_INVALID_ITEMS`.
 */
function normalizeItems(items: CreateSaleItemInput[]): NormalizedItems {
  if (!Array.isArray(items) || items.length === 0) {
    throw invalidItems('La venta debe tener al menos una línea');
  }

  const products: NormalizedItems['products'] = [];
  const plans: NormalizedItems['plans'] = [];

  for (const raw of items as unknown[]) {
    if (typeof raw !== 'object' || raw === null) {
      throw invalidItems('Cada línea de la venta debe ser un objeto');
    }
    const item = raw as {
      productId?: unknown;
      planId?: unknown;
      quantity?: unknown;
    };
    const hasProduct = item.productId !== undefined && item.productId !== null;
    const hasPlan = item.planId !== undefined && item.planId !== null;

    if (hasProduct === hasPlan) {
      throw invalidItems(
        'Cada línea debe indicar un producto (productId) o un plan (planId), no ambos',
      );
    }

    if (hasProduct) {
      const productId = normalizeUuid(item.productId, 'producto');
      if (
        typeof item.quantity !== 'number' ||
        !Number.isInteger(item.quantity) ||
        item.quantity < 1
      ) {
        throw invalidItems(
          'La cantidad de cada producto debe ser un entero mayor que cero',
        );
      }
      products.push({ productId, quantity: item.quantity });
      continue;
    }

    const planId = normalizeUuid(item.planId, 'plan');
    if (item.quantity !== undefined && item.quantity !== 1) {
      throw invalidItems('La cantidad de un plan de membresía es siempre 1');
    }
    plans.push({ planId });
  }

  if (new Set(products.map((p) => p.productId)).size !== products.length) {
    throw invalidItems('No se puede repetir un producto en la venta');
  }
  if (plans.length > MAX_PLAN_LINES) {
    throw invalidItems('Solo se puede vender un plan de membresía por venta');
  }

  products.sort((a, b) =>
    a.productId < b.productId ? -1 : a.productId > b.productId ? 1 : 0,
  );

  return { products, plans };
}

function normalizeUuid(value: unknown, label: string): string {
  const normalized =
    typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!UUID_PATTERN.test(normalized)) {
    throw invalidItems(`El ID del ${label} no es un UUID válido`);
  }
  return normalized;
}

function invalidItems(message: string): ApplicationError {
  return ApplicationError.validation(message, SaleErrorCode.INVALID_ITEMS);
}

/** Recorta por puntos de código (PostgreSQL cuenta caracteres, no UTF-16). */
function truncate(value: string, max: number): string {
  const chars = Array.from(value);
  return chars.length <= max ? value : chars.slice(0, max).join('');
}
