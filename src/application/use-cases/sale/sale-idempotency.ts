import { ApplicationError } from 'src/application/errors/application.error';
import { fromRepositoryError } from 'src/application/errors/error.mapper';
import { SaleErrorCode } from 'src/application/errors/sale-error-codes';
import { MembershipMapper } from 'src/application/mappers/membership.mapper';
import { UnitOfWorkRepositories } from 'src/application/shared/unit-of-work';
import { PaymentTypeEnum, Sale } from 'src/domain/entities/sale.entity';
import { CreateSaleOutput } from './dtos/create-sale.output';

/**
 * What a sale request asks for, normalized (lower-case ids, products sorted
 * by `productId`) so it can be compared with a stored sale.
 */
export interface SaleRequestFingerprint {
  userId: string;
  cashRegisterId: string;
  customerId: string | null;
  paymentType: PaymentTypeEnum;
  products: Array<{ productId: string; quantity: number }>;
  plans: Array<{ planId: string }>;
}

/**
 * Looks up the sale already registered with `idempotencyKey`.
 *
 * - No sale with that key -> `null` (the caller registers a new one).
 * - Same user and same payload -> the creation response rebuilt from the
 *   stored sale (current state: later installment payments are included).
 *   Reads only: no stock, membership or payment is written.
 * - Another user, or a different payment type / customer / cash register /
 *   lines -> THROWS `CONFLICT IDEMPOTENCY_KEY_REUSED`.
 *
 * Meant to run INSIDE `UnitOfWork.execute`: repository failures THROW.
 */
export async function findSaleReplay(
  repos: Pick<
    UnitOfWorkRepositories,
    | 'saleRepository'
    | 'saleItemRepository'
    | 'paymentRepository'
    | 'membershipRepository'
  >,
  idempotencyKey: string,
  request: SaleRequestFingerprint,
  today: Date,
): Promise<CreateSaleOutput | null> {
  const saleResult =
    await repos.saleRepository.findByIdempotencyKey(idempotencyKey);
  if (saleResult.isFailure()) {
    throw fromRepositoryError(saleResult.getError());
  }
  const sale = saleResult.getValue();
  if (sale === null || sale === undefined || sale.id === null) {
    return null;
  }
  const saleId = sale.id;

  const itemsResult = await repos.saleItemRepository.findBySaleId(saleId);
  if (itemsResult.isFailure()) {
    throw fromRepositoryError(itemsResult.getError());
  }
  const items = itemsResult.getValue();

  if (!matchesRequest(sale, items, request)) {
    throw idempotencyKeyReused();
  }

  const paymentsResult = await repos.paymentRepository.findBySaleId(saleId);
  if (paymentsResult.isFailure()) {
    throw fromRepositoryError(paymentsResult.getError());
  }

  const membershipsResult = await repos.membershipRepository.findAll({
    saleId,
  });
  if (membershipsResult.isFailure()) {
    throw fromRepositoryError(membershipsResult.getError());
  }

  return {
    id: saleId,
    cashRegisterId: sale.cashRegisterId,
    customerId: sale.customerId,
    paymentType: sale.paymentType,
    status: sale.status,
    total: sale.total,
    pendingBalance: sale.pendingBalance,
    items: items.map((item) => ({
      productId: item.productId,
      planId: item.planId,
      description: item.description,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      subtotal: item.subtotal,
    })),
    payments: paymentsResult.getValue().map((payment) => ({
      amount: payment.amount,
      method: payment.method,
    })),
    memberships: membershipsResult
      .getValue()
      .map((membership) => MembershipMapper.toResponseDTO(membership, today)),
    createdAt: sale.createdAt,
  };
}

export function idempotencyKeyReused(): ApplicationError {
  return ApplicationError.conflict(
    'Esta clave de idempotencia ya se usó para otra operación',
    SaleErrorCode.IDEMPOTENCY_KEY_REUSED,
  );
}

interface StoredLine {
  productId: string | null;
  planId: string | null;
  quantity: number;
}

function matchesRequest(
  sale: Sale,
  items: StoredLine[],
  request: SaleRequestFingerprint,
): boolean {
  if (
    normalizeId(sale.userId) !== normalizeId(request.userId) ||
    normalizeId(sale.cashRegisterId) !== normalizeId(request.cashRegisterId) ||
    normalizeId(sale.customerId) !== normalizeId(request.customerId) ||
    sale.paymentType !== request.paymentType
  ) {
    return false;
  }

  const storedProducts = items
    .filter((item) => item.productId !== null)
    .map((item) => `${normalizeId(item.productId)}:${item.quantity}`)
    .sort();
  const requestedProducts = request.products
    .map((line) => `${normalizeId(line.productId)}:${line.quantity}`)
    .sort();
  const storedPlans = items
    .filter((item) => item.planId !== null)
    .map((item) => normalizeId(item.planId))
    .sort();
  const requestedPlans = request.plans
    .map((line) => normalizeId(line.planId))
    .sort();

  return (
    sameList(storedProducts, requestedProducts) &&
    sameList(storedPlans, requestedPlans)
  );
}

function normalizeId(id: string | null): string | null {
  return id === null ? null : id.trim().toLowerCase();
}

function sameList(left: Array<string | null>, right: Array<string | null>) {
  return (
    left.length === right.length &&
    left.every((value, index) => value === right[index])
  );
}
