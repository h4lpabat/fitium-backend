import { ApplicationError } from 'src/application/errors/application.error';
import { AuthErrorCode } from 'src/application/errors/error-codes';
import {
  fromDomainError,
  fromRepositoryError,
} from 'src/application/errors/error.mapper';
import { SaleErrorCode } from 'src/application/errors/sale-error-codes';
import { AppLogger, LogData } from 'src/application/shared/app-logger';
import {
  UnitOfWork,
  UnitOfWorkRepositories,
} from 'src/application/shared/unit-of-work';
import {
  InventoryMovement,
  InventoryMovementTypeEnum,
} from 'src/domain/entities/inventory-movement.entity';
import { Sale, SaleStatusEnum } from 'src/domain/entities/sale.entity';
import { MembershipStatusEnum } from 'src/domain/enums/membership-status.enum';
import { DomainError } from 'src/domain/errors/domain.error';
import { bogotaToday } from 'src/shared/bogota-date';
import { Result } from 'src/shared/result';
import { applyStockDelta } from '../inventory-movement/apply-stock-delta';
import { CancelSaleInput } from './dtos/cancel-sale.input';
import { SaleDetailOutput } from './dtos/sale.output';
import { loadSaleDetail } from './load-sale-detail';
import { logSafely } from 'src/application/shared/log-safely';

/**
 * Anula una venta (`POST /sales/:id/cancel`) en UNA transacción.
 *
 * Reglas de negocio:
 * - Solo mientras la caja de la venta (`sale.cashRegisterId`) siga OPEN; si
 *   no, 409 `SALE_CASH_REGISTER_CLOSED`. El efecto en dinero es automático:
 *   el efectivo esperado, el resumen y el cierre excluyen los pagos de ventas
 *   CANCELLED. Como solo puede haber una caja abierta a la vez, todos los
 *   abonos de una venta cuya caja sigue abierta están en esa misma caja: la
 *   anulación nunca altera una caja ya cerrada.
 * - Cada línea de producto devuelve su cantidad al stock (aunque el producto
 *   esté inactivo) con un movimiento CANCELLATION positivo (saleId, usuario
 *   que anula). Las líneas de plan no tocan stock.
 * - Membresías de la venta: las ACTIVE vigentes o programadas pasan a
 *   CANCELLED; las EXPIRED (o ACTIVE ya vencidas) se quedan como están.
 * - Ventas a plazos: se anulan igual; los abonos y el saldo pendiente se
 *   conservan como historial.
 *
 * Orden de lecturas/bloqueos (coherente con la venta: caja -> cliente ->
 * productos; y con el abono: caja -> venta):
 * 0. Antes de la transacción no hay nada que validar sin leer la venta.
 * 1. Usuario autenticado: existe y está activo (sin bloqueo).
 * 2. Venta SIN bloqueo, solo para conocer su caja (`cashRegisterId` no
 *    cambia nunca). 404 si no existe; 409 si ya está anulada; el motivo se
 *    valida aquí con el dominio, antes de tomar ningún bloqueo.
 * 3. Caja de la venta `FOR SHARE` (`lockOpenForSale`): serializa con el
 *    cierre, que necesita bloqueo exclusivo. `false` -> caja cerrada.
 * 4. Venta `FOR UPDATE` (`lockSaleForPayment`, el mismo que el abono):
 *    serializa con abonos y con otra anulación simultánea.
 * 5. RELECTURA de la venta tras el bloqueo (READ COMMITTED: ve lo confirmado
 *    por quien tuviera el bloqueo antes) y nueva comprobación de estado.
 * 6. Líneas de la venta. Si hay línea de plan: cliente `FOR NO KEY UPDATE`
 *    (`lockCustomer`, el mismo que una venta de plan), para que una venta de
 *    plan simultánea del mismo cliente no encadene su fecha de inicio con
 *    una membresía que esta anulación va a cancelar. Con el cliente
 *    bloqueado: si una membresía vigente/programada de esta venta tiene
 *    detrás una renovación encadenada de OTRA venta no anulada, 409
 *    `SALE_HAS_LATER_MEMBERSHIP` (anular primero la posterior; si no, el
 *    cliente quedaría sin cobertura hasta el inicio de la posterior).
 * 7. Escrituras: stock en orden de `productId` (mismo orden que la venta),
 *    un movimiento CANCELLATION por línea de producto, membresías y, por
 *    último, la cabecera de la venta.
 *
 * Todo fallo LANZA dentro de `unitOfWork.execute`: rollback completo.
 */
export class CancelSaleUseCase {
  constructor(
    private readonly unitOfWork: UnitOfWork,
    private readonly logger: AppLogger,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async execute(
    userId: string,
    saleId: string,
    input: CancelSaleInput,
  ): Promise<Result<SaleDetailOutput, ApplicationError>> {
    const now = this.clock();
    const today = bogotaToday(now);

    const transactionResult = await this.unitOfWork.execute(async (repos) => {
      const {
        userRepository,
        cashRegisterRepository,
        paymentRepository,
        saleRepository,
        saleItemRepository,
        productRepository,
        inventoryMovementRepository,
        membershipRepository,
      } = repos;

      // --- 1. Usuario autenticado ------------------------------------------
      const userResult = await userRepository.findById(userId);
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
      const cancelledById = user.id;

      // --- 2. Venta sin bloqueo: caja + validaciones tempranas -------------
      const unlocked = await readSale(repos, saleId);
      // Valida el motivo (y el estado) antes de bloquear nada.
      cancelSale(unlocked, cancelledById, input?.reason, now);

      // --- 3. Caja de la venta: bloqueo compartido ------------------------
      const cashLock = await cashRegisterRepository.lockOpenForSale(
        unlocked.cashRegisterId,
      );
      if (cashLock.isFailure()) {
        throw fromRepositoryError(cashLock.getError());
      }
      if (!cashLock.getValue()) {
        throw ApplicationError.conflict(
          'La caja de la venta ya está cerrada: no se puede anular',
          SaleErrorCode.CASH_REGISTER_CLOSED,
          { saleId: unlocked.id, cashRegisterId: unlocked.cashRegisterId },
        );
      }

      // --- 4. Venta: bloqueo exclusivo ------------------------------------
      const saleLock = await paymentRepository.lockSaleForPayment(
        unlocked.id as string,
      );
      if (saleLock.isFailure()) {
        throw fromRepositoryError(saleLock.getError());
      }
      if (!saleLock.getValue()) {
        throw saleNotFound();
      }

      // --- 5. Relectura tras el bloqueo -----------------------------------
      const sale = await readSale(repos, unlocked.id as string);
      const cancelled = cancelSale(sale, cancelledById, input?.reason, now);
      const saleIdLocked = sale.id as string;

      // --- 6. Líneas y, si hay plan, bloqueo del cliente -------------------
      const itemsResult = await saleItemRepository.findBySaleId(saleIdLocked);
      if (itemsResult.isFailure()) {
        throw fromRepositoryError(itemsResult.getError());
      }
      const items = itemsResult.getValue();

      const hasPlan = items.some((line) => line.planId !== null);
      if (hasPlan && sale.customerId !== null) {
        const customerLock = await membershipRepository.lockCustomer(
          sale.customerId,
        );
        if (customerLock.isFailure()) {
          throw fromRepositoryError(customerLock.getError());
        }
        // `false` (cliente inexistente) no puede darse por la FK; no bloquea
        // la anulación.

        // Con el cliente ya bloqueado, ninguna venta de plan simultánea
        // puede encadenar otra membresía mientras comprobamos.
        await rejectIfLaterMembership(
          repos,
          saleIdLocked,
          sale.customerId,
          today,
        );
      }

      // --- 7. Escrituras --------------------------------------------------
      const productLines = items
        .filter((line) => line.productId !== null)
        .map((line) => ({
          productId: line.productId as string,
          quantity: line.quantity,
        }))
        .sort((a, b) =>
          a.productId < b.productId ? -1 : a.productId > b.productId ? 1 : 0,
        );

      for (const line of productLines) {
        // `increaseStock` no mira `isActive`: un producto inactivo también
        // recupera su stock.
        await applyStockDelta(productRepository, line.productId, line.quantity);
      }

      for (const line of productLines) {
        const movementResult = InventoryMovement.create({
          productId: line.productId,
          userId: cancelledById,
          saleId: saleIdLocked,
          type: InventoryMovementTypeEnum.CANCELLATION,
          quantity: line.quantity,
        });
        if (movementResult.isFailure()) {
          throw fromDomainError(movementResult.getError());
        }
        const saved = await inventoryMovementRepository.create(
          movementResult.getValue(),
        );
        if (saved.isFailure()) {
          throw fromRepositoryError(saved.getError());
        }
      }

      const membershipsResult = await membershipRepository.cancelActiveBySaleId(
        saleIdLocked,
        today,
      );
      if (membershipsResult.isFailure()) {
        throw fromRepositoryError(membershipsResult.getError());
      }

      const updated = await saleRepository.update(cancelled);
      if (updated.isFailure()) {
        throw fromRepositoryError(updated.getError());
      }

      const detail = await loadSaleDetail(
        repos,
        updated.getValue(),
        today,
        items,
      );
      const audit: CancellationAudit = {
        previousStatus: sale.status,
        restoredStockLineCount: productLines.length,
        restoredStockUnits: productLines.reduce(
          (sum, line) => sum + line.quantity,
          0,
        ),
        cancelledMembershipCount: membershipsResult.getValue(),
      };
      return { detail, audit };
    });

    if (transactionResult.isFailure()) {
      const raw = transactionResult.getError();
      const error =
        raw instanceof ApplicationError
          ? raw
          : ApplicationError.internal(
              'No se pudo anular la venta',
              SaleErrorCode.CANCEL_FAILED,
              raw,
            );
      this.logFailure(saleId, error);

      return Result.fail(error);
    }

    // Después del commit: un rollback nunca registra "venta anulada".
    const { detail, audit } = transactionResult.getValue();
    logSafely(this.logger, 'info', 'sale.cancelled', () => ({
      saleId: detail.id,
      previousStatus: audit.previousStatus,
      paymentType: detail.paymentType,
      total: detail.total,
      // Abonos de la venta: todos están en su caja (sigue abierta) y dejan de
      // contar en el efectivo esperado y el cierre al quedar CANCELLED.
      reversedAmount: detail.payments.reduce(
        (sum, payment) => sum + payment.amount,
        0,
      ),
      pendingBalance: detail.pendingBalance,
      cashRegisterId: detail.cashRegisterId,
      customerId: detail.customerId,
      restoredStockLineCount: audit.restoredStockLineCount,
      restoredStockUnits: audit.restoredStockUnits,
      cancelledMembershipCount: audit.cancelledMembershipCount,
      // El motivo es texto libre (puede traer datos personales): solo su
      // longitud. El texto completo queda en la venta (GET /sales/:id).
      reasonLength: Array.from(detail.cancellationReason ?? '').length,
    }));

    return Result.ok(detail);
  }

  /**
   * - Conflictos de negocio relevantes para auditoría -> warn
   *   `sale.cancel.rejected` (intentos de anular algo que no se puede).
   * - Fallos de infraestructura / inesperados -> error `sale.cancel.failed`.
   * - El resto (404, motivo inválido, cuenta inactiva) no se registra: ya
   *   aparece en el access log.
   */
  private logFailure(saleId: string, error: ApplicationError): void {
    if (error.kind === 'INFRASTRUCTURE' || error.kind === 'INTERNAL') {
      logSafely(this.logger, 'warn', 'sale.cancel.failed', () => ({
        saleId,
        code: error.code,
      }));
      return;
    }
    if (error.kind === 'CONFLICT' && AUDITED_REJECTIONS.has(error.code)) {
      const details = (error.details ?? {}) as Record<string, unknown>;
      const data: LogData = { saleId, code: error.code };
      for (const key of REJECTION_DETAIL_KEYS) {
        if (details[key] !== undefined) {
          data[key] = details[key];
        }
      }
      logSafely(this.logger, 'warn', 'sale.cancel.rejected', () => data);
    }
  }
}

/** Lo que solo se conoce dentro de la transacción y se registra tras el commit. */
interface CancellationAudit {
  previousStatus: SaleStatusEnum;
  restoredStockLineCount: number;
  restoredStockUnits: number;
  cancelledMembershipCount: number;
}

/** Conflictos de anulación que interesan para auditoría/soporte. */
const AUDITED_REJECTIONS: ReadonlySet<string> = new Set([
  SaleErrorCode.ALREADY_CANCELLED,
  SaleErrorCode.CASH_REGISTER_CLOSED,
  SaleErrorCode.HAS_LATER_MEMBERSHIP,
]);

/** Ids del detalle del error que se copian al log (nunca texto libre). */
const REJECTION_DETAIL_KEYS = [
  'cashRegisterId',
  'laterSaleId',
  'laterMembershipId',
] as const;

/**
 * I1: si una membresía de esta venta que se va a cancelar (ACTIVE con
 * `endDate > today`) tiene detrás una renovación encadenada de OTRA venta no
 * anulada (`startDate >= endDate`), anularla dejaría al cliente sin cobertura
 * entre hoy y el inicio de la posterior. Se rechaza con 409: hay que anular
 * primero la venta posterior. LANZA.
 */
async function rejectIfLaterMembership(
  { membershipRepository }: UnitOfWorkRepositories,
  saleId: string,
  customerId: string,
  today: Date,
): Promise<void> {
  const ownResult = await membershipRepository.findAll({ saleId });
  if (ownResult.isFailure()) {
    throw fromRepositoryError(ownResult.getError());
  }

  const endDates = ownResult
    .getValue()
    .filter(
      (membership) =>
        membership.status === MembershipStatusEnum.ACTIVE &&
        membership.endDate.getTime() > today.getTime(),
    )
    .map((membership) => membership.endDate.getTime());
  if (endDates.length === 0) {
    return;
  }

  const laterResult = await membershipRepository.findLaterChained({
    customerId,
    fromDate: new Date(Math.min(...endDates)),
    excludeSaleId: saleId,
  });
  if (laterResult.isFailure()) {
    throw fromRepositoryError(laterResult.getError());
  }
  const later = laterResult.getValue();
  if (later !== null) {
    throw ApplicationError.conflict(
      'El cliente tiene un plan posterior comprado después de este. Anula primero esa venta.',
      SaleErrorCode.HAS_LATER_MEMBERSHIP,
      {
        saleId,
        laterSaleId: later.saleId,
        laterMembershipId: later.membershipId,
      },
    );
  }
}

async function readSale(
  { saleRepository }: UnitOfWorkRepositories,
  saleId: string,
): Promise<Sale> {
  const saleResult = await saleRepository.findById(saleId);
  if (saleResult.isFailure()) {
    throw fromRepositoryError(saleResult.getError());
  }
  const sale = saleResult.getValue();
  if (sale === null || sale === undefined || sale.id === null) {
    throw saleNotFound();
  }
  return sale;
}

/**
 * Aplica `Sale.cancel` y traduce sus fallos a códigos de anulación. LANZA.
 */
function cancelSale(
  sale: Sale,
  cancelledById: string,
  reason: unknown,
  now: Date,
): Sale {
  if (sale.isCancelled()) {
    throw ApplicationError.conflict(
      'La venta ya está anulada',
      SaleErrorCode.ALREADY_CANCELLED,
      { saleId: sale.id },
    );
  }

  const result = sale.cancel({
    cancelledById,
    reason: reason as string,
    cancelledAt: now,
  });
  if (result.isFailure()) {
    throw toCancelError(result.getError());
  }
  return result.getValue();
}

function toCancelError(error: DomainError): ApplicationError {
  if (
    error.code === 'VALIDATION' &&
    error.details?.field === 'cancellationReason'
  ) {
    return new ApplicationError(
      error.message,
      'VALIDATION',
      SaleErrorCode.INVALID_CANCELLATION_REASON,
      { cause: error, details: error.details },
    );
  }
  return fromDomainError(error);
}

function saleNotFound(): ApplicationError {
  return ApplicationError.notFound(
    'Venta no encontrada',
    SaleErrorCode.NOT_FOUND,
  );
}
