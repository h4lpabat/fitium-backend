import { Membership } from 'src/domain/entities/membership.entity';
import { bogotaToday } from 'src/shared/bogota-date';
import {
  CANCELLATION_REASONS,
  CATALOG_CATEGORIES,
  CATALOG_CUSTOMERS,
  CATALOG_PLANS,
  CATALOG_PRODUCTS,
  COLOMBIAN_MOBILE_PREFIXES,
  CatalogCustomer,
  CatalogPlan,
  CatalogProduct,
  CategoryKey,
  PlanKey,
} from './colombian-gym-catalog';
import { SeededRandom } from './seeded-random';

// ============================================================================
// Rows: same field names as the Prisma models, ready for `createMany`.
// ============================================================================

export interface CategoryRow {
  id: string;
  name: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface ProductRow {
  id: string;
  categoryId: string;
  name: string;
  price: number;
  stock: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface MembershipPlanRow {
  id: string;
  name: string;
  durationDays: number | null;
  durationMonths: number | null;
  price: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface CustomerRow {
  id: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  email: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface CashRegisterRow {
  id: string;
  registerNumber: number;
  openedById: string;
  closedById: string | null;
  openedAt: Date;
  closedAt: Date | null;
  initialAmount: number;
  expectedAmount: number | null;
  countedAmount: number | null;
  status: 'OPEN' | 'CLOSED';
  createdAt: Date;
  updatedAt: Date;
}

export interface SaleRow {
  id: string;
  saleNumber: number;
  cashRegisterId: string;
  userId: string;
  customerId: string | null;
  paymentType: 'CASH' | 'INSTALLMENTS';
  total: number;
  pendingBalance: number;
  status: 'PAID' | 'PENDING' | 'CANCELLED';
  cancelledAt: Date | null;
  cancelledById: string | null;
  cancellationReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface SaleDetailRow {
  id: string;
  saleId: string;
  productId: string | null;
  planId: string | null;
  description: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface MembershipRow {
  id: string;
  customerId: string;
  planId: string;
  saleId: string;
  startDate: Date;
  endDate: Date;
  status: 'ACTIVE' | 'EXPIRED' | 'CANCELLED';
  createdAt: Date;
  updatedAt: Date;
}

export interface PaymentRow {
  id: string;
  saleId: string;
  cashRegisterId: string;
  userId: string;
  amount: number;
  method: 'CASH' | 'TRANSFER';
  createdAt: Date;
  updatedAt: Date;
}

export interface InventoryMovementRow {
  id: string;
  productId: string;
  userId: string;
  saleId: string | null;
  type: 'IN' | 'SALE' | 'ADJUSTMENT' | 'CANCELLATION';
  quantity: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface ColombianGymDataset {
  categories: CategoryRow[];
  products: ProductRow[];
  membershipPlans: MembershipPlanRow[];
  customers: CustomerRow[];
  cashRegisters: CashRegisterRow[];
  sales: SaleRow[];
  saleDetails: SaleDetailRow[];
  memberships: MembershipRow[];
  payments: PaymentRow[];
  inventoryMovements: InventoryMovementRow[];
}

export interface ColombianGymDatasetOptions {
  /** Current instant: everything is placed at or before it. */
  now: Date;
  /** The administrator who performs every action of the simulated gym. */
  adminUserId: string;
  /** Same seed + same `now` = same data. */
  randomSeed?: number;
}

// ============================================================================
// Simulation settings
// ============================================================================

const DEFAULT_RANDOM_SEED = 2026;
/** Days of history before today, each with its own (closed) cash register. */
const HISTORY_DAYS = 90;
const RESTOCK_EVERY_DAYS = 30;
const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
/** Colombia is UTC-5 all year round. */
const BOGOTA_OFFSET_HOURS = 5;
const REGISTER_OPENING = { hour: 5, minute: 30 };
const REGISTER_CLOSING = { hour: 21, minute: 30 };
/** Counter operations stop this long before the register is closed. */
const LAST_OPERATION_BEFORE_CLOSING_MS = 30 * MINUTE_MS;
const REGISTER_INITIAL_AMOUNT = 100_000;
const CASH_PAYMENT_PROBABILITY = 0.55;
const CUSTOMER_ON_PRODUCT_SALE_PROBABILITY = 0.4;
/** Days between back-to-back renewals: never overlaps a one-month plan. */
const RENEWAL_GAP_DAYS = 31;
const INSTALLMENT_SECOND_PAYMENT_AFTER_DAYS = 15;
const CANCELLED_PRODUCT_SALE_DAYS_AGO = 6;
/** Days ago → difference between counted and expected cash at closing. */
const CASH_COUNT_DIFFERENCES = new Map<number, number>([
  [3, -2_000],
  [17, 1_000],
]);

// ============================================================================
// Builder
// ============================================================================

/**
 * Builds a fictitious but coherent history for a single Colombian gym:
 * 15 current members, former members, one cancelled plan, ~3 months of daily
 * cash registers, counter sales, installments and an inventory ledger.
 *
 * Pure function: no database access. The rows respect the same invariants the
 * application enforces (stock never negative, one open register, sale totals,
 * expected cash at closing, membership end dates computed by the domain).
 */
export function buildColombianGymDataset(
  options: ColombianGymDatasetOptions,
): ColombianGymDataset {
  return new ColombianGymDatasetBuilder(options).build();
}

interface ProductState {
  row: ProductRow;
  catalog: CatalogProduct;
}

interface SaleLineInput {
  productId: string | null;
  planId: string | null;
  description: string;
  quantity: number;
  unitPrice: number;
}

class ColombianGymDatasetBuilder {
  private readonly random: SeededRandom;
  private readonly now: Date;
  private readonly today: Date;
  private readonly adminUserId: string;

  private readonly dataset: ColombianGymDataset = {
    categories: [],
    products: [],
    membershipPlans: [],
    customers: [],
    cashRegisters: [],
    sales: [],
    saleDetails: [],
    memberships: [],
    payments: [],
    inventoryMovements: [],
  };

  private readonly registersByDaysAgo = new Map<number, CashRegisterRow>();
  private readonly plansByKey = new Map<PlanKey, MembershipPlanRow>();
  private readonly productStates: ProductState[] = [];
  private readonly activeMembers: CustomerRow[] = [];
  private readonly usedPhones = new Set<string>();

  constructor(options: ColombianGymDatasetOptions) {
    this.random = new SeededRandom(options.randomSeed ?? DEFAULT_RANDOM_SEED);
    this.now = new Date(options.now.getTime());
    this.today = bogotaToday(this.now);
    this.adminUserId = options.adminUserId;
  }

  build(): ColombianGymDataset {
    this.createCashRegisters();
    this.createCatalog();
    this.createCustomersAndMemberships();
    this.createCounterSales();
    this.numberSales();
    this.closeCashRegisters();
    return this.dataset;
  }

  // --------------------------------------------------------------------------
  // Time helpers (business days are Bogota calendar days)
  // --------------------------------------------------------------------------

  private calendarDay(daysAgo: number): Date {
    return new Date(this.today.getTime() - daysAgo * DAY_MS);
  }

  private bogotaInstant(daysAgo: number, hour: number, minute: number): Date {
    return new Date(
      this.calendarDay(daysAgo).getTime() +
        (hour + BOGOTA_OFFSET_HOURS) * HOUR_MS +
        minute * MINUTE_MS,
    );
  }

  private daysAgoOf(calendarDay: Date): number {
    return Math.round((this.today.getTime() - calendarDay.getTime()) / DAY_MS);
  }

  /** Random instant while the register of that day accepts operations. */
  private randomOperationInstant(daysAgo: number, notBefore?: Date): Date {
    const register = this.registerOf(daysAgo);
    const windowEnd =
      register.closedAt === null
        ? this.now.getTime()
        : register.closedAt.getTime() - LAST_OPERATION_BEFORE_CLOSING_MS;
    const windowStart = Math.max(
      register.openedAt.getTime(),
      notBefore?.getTime() ?? 0,
    );
    if (windowStart >= windowEnd) {
      return new Date(windowEnd);
    }
    return new Date(
      windowStart + Math.floor(this.random.next() * (windowEnd - windowStart)),
    );
  }

  private earliest(...instants: Date[]): Date {
    return new Date(Math.min(...instants.map((instant) => instant.getTime())));
  }

  // --------------------------------------------------------------------------
  // Cash registers
  // --------------------------------------------------------------------------

  private createCashRegisters(): void {
    for (let daysAgo = HISTORY_DAYS; daysAgo >= 1; daysAgo -= 1) {
      const openedAt = this.bogotaInstant(
        daysAgo,
        REGISTER_OPENING.hour,
        REGISTER_OPENING.minute,
      );
      const closedAt = this.bogotaInstant(
        daysAgo,
        REGISTER_CLOSING.hour,
        REGISTER_CLOSING.minute,
      );
      this.addRegister(daysAgo, openedAt, closedAt);
    }

    // Today's register is still open. If the seed runs before the usual
    // opening time it is opened at the start of the day instead.
    const usualOpening = this.bogotaInstant(
      0,
      REGISTER_OPENING.hour,
      REGISTER_OPENING.minute,
    );
    const openedToday =
      usualOpening.getTime() <= this.now.getTime()
        ? usualOpening
        : this.bogotaInstant(0, 0, 0);
    this.addRegister(0, openedToday, null);
  }

  private addRegister(
    daysAgo: number,
    openedAt: Date,
    closedAt: Date | null,
  ): void {
    const register: CashRegisterRow = {
      id: this.random.uuid(),
      // Registers are added from the oldest to today's.
      registerNumber: this.dataset.cashRegisters.length + 1,
      openedById: this.adminUserId,
      closedById: closedAt === null ? null : this.adminUserId,
      openedAt,
      closedAt,
      initialAmount: REGISTER_INITIAL_AMOUNT,
      expectedAmount: null,
      countedAmount: null,
      status: closedAt === null ? 'OPEN' : 'CLOSED',
      createdAt: openedAt,
      updatedAt: closedAt ?? openedAt,
    };
    this.registersByDaysAgo.set(daysAgo, register);
    this.dataset.cashRegisters.push(register);
  }

  private registerOf(daysAgo: number): CashRegisterRow {
    const register = this.registersByDaysAgo.get(daysAgo);
    if (register === undefined) {
      throw new Error(`Seed: no cash register ${daysAgo} days ago`);
    }
    return register;
  }

  /** Same formula as the app when closing: initial + cash of live sales. */
  private closeCashRegisters(): void {
    const cancelledSaleIds = new Set(
      this.dataset.sales
        .filter((sale) => sale.status === 'CANCELLED')
        .map((sale) => sale.id),
    );

    for (const [daysAgo, register] of this.registersByDaysAgo) {
      if (register.status !== 'CLOSED') continue;
      const cashPaymentsTotal = this.dataset.payments
        .filter(
          (payment) =>
            payment.cashRegisterId === register.id &&
            payment.method === 'CASH' &&
            !cancelledSaleIds.has(payment.saleId),
        )
        .reduce((sum, payment) => sum + payment.amount, 0);

      register.expectedAmount = register.initialAmount + cashPaymentsTotal;
      register.countedAmount =
        register.expectedAmount + (CASH_COUNT_DIFFERENCES.get(daysAgo) ?? 0);
    }
  }

  // --------------------------------------------------------------------------
  // Catalog: categories, products (with initial stock) and plans
  // --------------------------------------------------------------------------

  private createCatalog(): void {
    const catalogCreatedAt = this.bogotaInstant(HISTORY_DAYS, 5, 0);
    const categoryIds = new Map<CategoryKey, string>();

    for (const category of CATALOG_CATEGORIES) {
      const row: CategoryRow = {
        id: this.random.uuid(),
        name: category.name,
        isActive: true,
        createdAt: catalogCreatedAt,
        updatedAt: catalogCreatedAt,
      };
      categoryIds.set(category.key, row.id);
      this.dataset.categories.push(row);
    }

    for (const product of CATALOG_PRODUCTS) {
      const row: ProductRow = {
        id: this.random.uuid(),
        categoryId: categoryIds.get(product.categoryKey),
        name: product.name,
        price: product.price,
        stock: 0,
        isActive: product.isActive,
        createdAt: catalogCreatedAt,
        updatedAt: catalogCreatedAt,
      };
      this.productStates.push({ row, catalog: product });
      this.dataset.products.push(row);
      this.addInventoryMovement(
        row,
        'IN',
        product.initialStock,
        this.bogotaInstant(HISTORY_DAYS, 5, 10),
        null,
      );
    }

    for (const plan of CATALOG_PLANS) {
      const row: MembershipPlanRow = {
        id: this.random.uuid(),
        name: plan.name,
        durationDays: plan.durationDays,
        durationMonths: plan.durationMonths,
        price: plan.price,
        isActive: true,
        createdAt: catalogCreatedAt,
        updatedAt: catalogCreatedAt,
      };
      this.plansByKey.set(plan.key, row);
      this.dataset.membershipPlans.push(row);
    }
  }

  private addInventoryMovement(
    product: ProductRow,
    type: InventoryMovementRow['type'],
    quantity: number,
    createdAt: Date,
    saleId: string | null,
  ): void {
    if (quantity === 0) return;
    const nextStock = product.stock + quantity;
    if (nextStock < 0) {
      throw new Error(`Seed: stock of "${product.name}" would go negative`);
    }
    product.stock = nextStock;
    product.updatedAt = createdAt;
    this.dataset.inventoryMovements.push({
      id: this.random.uuid(),
      productId: product.id,
      userId: this.adminUserId,
      saleId,
      type,
      quantity,
      createdAt,
      updatedAt: createdAt,
    });
  }

  // --------------------------------------------------------------------------
  // Customers and their memberships
  // --------------------------------------------------------------------------

  private createCustomersAndMemberships(): void {
    for (const catalogCustomer of CATALOG_CUSTOMERS) {
      const customer = this.createCustomer(catalogCustomer);
      const { profile } = catalogCustomer;

      switch (profile.kind) {
        case 'ACTIVE':
          this.createActiveMemberHistory(customer, profile);
          this.activeMembers.push(customer);
          break;
        case 'EXPIRED':
          this.createExpiredMembership(customer, profile.planKey);
          customer.isActive = !profile.leftTheGym;
          break;
        case 'CANCELLED':
          this.createCancelledMembership(customer, profile.planKey);
          break;
        case 'DAY_PASS':
          this.createPlanSale(customer, 'DAY_PASS', 1, 'FULL');
          break;
      }

      // The customer was registered right before their first purchase.
      const firstSale = this.dataset.sales
        .filter((sale) => sale.customerId === customer.id)
        .sort(
          (left, right) => left.createdAt.getTime() - right.createdAt.getTime(),
        )[0];
      customer.createdAt = new Date(
        firstSale.createdAt.getTime() - 5 * MINUTE_MS,
      );
      customer.updatedAt = customer.createdAt;
    }
  }

  private createCustomer(catalogCustomer: CatalogCustomer): CustomerRow {
    const row: CustomerRow = {
      id: this.random.uuid(),
      firstName: catalogCustomer.firstName,
      lastName: catalogCustomer.lastName,
      phone: catalogCustomer.hasPhone ? this.uniqueMobilePhone() : null,
      email: catalogCustomer.hasEmail
        ? this.fictitiousEmail(catalogCustomer)
        : null,
      isActive: true,
      createdAt: this.now,
      updatedAt: this.now,
    };
    this.dataset.customers.push(row);
    return row;
  }

  private uniqueMobilePhone(): string {
    for (;;) {
      const prefix = this.random.pick(COLOMBIAN_MOBILE_PREFIXES);
      const subscriber = String(this.random.integerBetween(0, 9_999_999));
      const phone = prefix + subscriber.padStart(7, '0');
      if (!this.usedPhones.has(phone)) {
        this.usedPhones.add(phone);
        return phone;
      }
    }
  }

  /** `andres.restrepo@example.com`: reserved domain, never a real inbox. */
  private fictitiousEmail(catalogCustomer: CatalogCustomer): string {
    const toAscii = (text: string): string =>
      text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const firstName = toAscii(catalogCustomer.firstName).split(' ')[0];
    const lastName = toAscii(catalogCustomer.lastName).split(' ')[0];
    return `${firstName}.${lastName}@example.com`;
  }

  private createActiveMemberHistory(
    customer: CustomerRow,
    profile: Extract<CatalogCustomer['profile'], { kind: 'ACTIVE' }>,
  ): void {
    const startDaysAgo = this.activeStartDaysAgo(profile);

    // Previous back-to-back memberships of the same plan, oldest first.
    const renewalStarts: number[] = [];
    for (let renewal = profile.renewals; renewal >= 1; renewal -= 1) {
      const previousStart = startDaysAgo + renewal * RENEWAL_GAP_DAYS;
      if (previousStart <= HISTORY_DAYS) renewalStarts.push(previousStart);
    }
    for (const previousStart of renewalStarts) {
      this.createPlanSale(customer, profile.planKey, previousStart, 'FULL');
    }

    const membership = this.createPlanSale(
      customer,
      profile.planKey,
      startDaysAgo,
      profile.payment,
    );
    if (membership.endDate.getTime() <= this.today.getTime()) {
      throw new Error('Seed: an active membership already ended');
    }
  }

  private activeStartDaysAgo(
    profile: Extract<CatalogCustomer['profile'], { kind: 'ACTIVE' }>,
  ): number {
    if (profile.payment === 'INSTALLMENTS_SETTLED') return 60;
    if (profile.payment === 'INSTALLMENTS_PENDING') return 12;

    const maxDaysAgoByPlan: Record<PlanKey, number> = {
      DAY_PASS: 0,
      WEEK: 6,
      FORTNIGHT: 14,
      MONTHLY: 27,
      STUDENT_MONTHLY: 27,
      QUARTERLY: 80,
    };
    return this.random.integerBetween(0, maxDaysAgoByPlan[profile.planKey]);
  }

  private createExpiredMembership(
    customer: CustomerRow,
    planKey: PlanKey,
  ): void {
    const startDaysAgo =
      planKey === 'FORTNIGHT'
        ? this.random.integerBetween(20, 50)
        : this.random.integerBetween(35, 58);
    const membership = this.createPlanSale(
      customer,
      planKey,
      startDaysAgo,
      'FULL',
    );
    if (membership.endDate.getTime() > this.today.getTime()) {
      throw new Error('Seed: an expired membership has not ended yet');
    }
  }

  private createCancelledMembership(
    customer: CustomerRow,
    planKey: PlanKey,
  ): void {
    const membership = this.createPlanSale(customer, planKey, 10, 'FULL');
    const sale = this.dataset.sales.find(
      (candidate) => candidate.id === membership.saleId,
    );
    const cancelledAt = new Date(sale.createdAt.getTime() + 20 * MINUTE_MS);
    this.cancelSale(sale, cancelledAt, CANCELLATION_REASONS.membership);
    membership.status = 'CANCELLED';
    membership.updatedAt = cancelledAt;
  }

  /** Sells a plan on that day and creates the membership it grants. */
  private createPlanSale(
    customer: CustomerRow,
    planKey: PlanKey,
    startDaysAgo: number,
    payment: 'FULL' | 'INSTALLMENTS_SETTLED' | 'INSTALLMENTS_PENDING',
  ): MembershipRow {
    const plan = this.plansByKey.get(planKey);
    const catalogPlan = CATALOG_PLANS.find(
      (candidate) => candidate.key === planKey,
    ) as CatalogPlan;
    const soldAt = this.randomOperationInstant(startDaysAgo);
    const isInstallments = payment !== 'FULL';

    const sale = this.createSale({
      customerId: customer.id,
      daysAgo: startDaysAgo,
      createdAt: soldAt,
      paymentType: isInstallments ? 'INSTALLMENTS' : 'CASH',
      lines: [
        {
          productId: null,
          planId: plan.id,
          description: `Membresía ${catalogPlan.name}`,
          quantity: 1,
          unitPrice: plan.price,
        },
      ],
    });

    if (isInstallments) {
      const firstInstallment = Math.round(plan.price / 2);
      this.addPayment(sale, firstInstallment, startDaysAgo, soldAt);
      if (payment === 'INSTALLMENTS_SETTLED') {
        const secondDaysAgo = Math.max(
          0,
          startDaysAgo - INSTALLMENT_SECOND_PAYMENT_AFTER_DAYS,
        );
        const secondPaidAt = this.randomOperationInstant(secondDaysAgo, soldAt);
        this.addPayment(
          sale,
          plan.price - firstInstallment,
          secondDaysAgo,
          secondPaidAt,
        );
      }
    } else {
      this.addPayment(sale, plan.price, startDaysAgo, soldAt);
    }

    return this.createMembership(customer, plan, sale, startDaysAgo);
  }

  private createMembership(
    customer: CustomerRow,
    plan: MembershipPlanRow,
    sale: SaleRow,
    startDaysAgo: number,
  ): MembershipRow {
    // The domain computes the end date: the seed never drifts from the app.
    const domainResult = Membership.create({
      customerId: customer.id,
      planId: plan.id,
      saleId: sale.id,
      startDate: this.calendarDay(startDaysAgo),
      durationDays: plan.durationDays,
      durationMonths: plan.durationMonths,
    });
    if (domainResult.isFailure()) {
      throw new Error(
        `Seed: invalid membership (${domainResult.getError().message})`,
      );
    }
    const domainMembership = domainResult.getValue();
    const hasEnded = domainMembership.endDate.getTime() <= this.today.getTime();

    // The nightly job (00:05 Bogota) marks ended memberships as expired.
    const expiredAt = this.earliest(
      new Date(
        domainMembership.endDate.getTime() +
          BOGOTA_OFFSET_HOURS * HOUR_MS +
          5 * MINUTE_MS,
      ),
      this.now,
    );

    const row: MembershipRow = {
      id: this.random.uuid(),
      customerId: customer.id,
      planId: plan.id,
      saleId: sale.id,
      startDate: domainMembership.startDate,
      endDate: domainMembership.endDate,
      status: hasEnded ? 'EXPIRED' : 'ACTIVE',
      createdAt: sale.createdAt,
      updatedAt: hasEnded ? expiredAt : sale.createdAt,
    };
    this.dataset.memberships.push(row);
    return row;
  }

  // --------------------------------------------------------------------------
  // Counter sales (drinks, snacks, supplements, accessories)
  // --------------------------------------------------------------------------

  private createCounterSales(): void {
    for (let daysAgo = HISTORY_DAYS; daysAgo >= 0; daysAgo -= 1) {
      if (daysAgo < HISTORY_DAYS && daysAgo % RESTOCK_EVERY_DAYS === 0) {
        this.restock(daysAgo);
      }

      const isSunday = this.calendarDay(daysAgo).getUTCDay() === 0;
      const salesCount =
        daysAgo === 0
          ? this.random.integerBetween(0, 3)
          : isSunday
            ? this.random.integerBetween(0, 2)
            : this.random.integerBetween(1, 4);

      const saleTimes = Array.from({ length: salesCount }, () =>
        this.randomOperationInstant(daysAgo),
      ).sort((left, right) => left.getTime() - right.getTime());

      saleTimes.forEach((soldAt, index) => {
        const sale = this.createCounterSale(daysAgo, soldAt);
        const shouldCancel =
          sale !== null &&
          daysAgo === CANCELLED_PRODUCT_SALE_DAYS_AGO &&
          index === 0;
        if (shouldCancel) {
          this.cancelCounterSale(sale);
        }
      });
    }
  }

  private restock(daysAgo: number): void {
    const restockedAt = this.bogotaInstant(daysAgo, 5, 40);
    if (restockedAt.getTime() > this.now.getTime()) return;
    for (const { row, catalog } of this.productStates) {
      if (!catalog.isRestocked || !catalog.isActive) continue;
      this.addInventoryMovement(
        row,
        'IN',
        catalog.initialStock - row.stock,
        restockedAt,
        null,
      );
    }
  }

  private createCounterSale(daysAgo: number, soldAt: Date): SaleRow | null {
    const linesCount = this.random.chance(0.7) ? 1 : 2;
    const lines: SaleLineInput[] = [];
    const reserved = new Map<string, number>();

    for (let attempt = 0; attempt < linesCount * 4; attempt += 1) {
      if (lines.length === linesCount) break;
      const candidates = this.productStates.filter(
        ({ row, catalog }) =>
          catalog.isActive &&
          catalog.weight > 0 &&
          row.stock - (reserved.get(row.id) ?? 0) > 0 &&
          !lines.some((line) => line.productId === row.id),
      );
      if (candidates.length === 0) break;

      const chosen = this.random.pickWeighted(
        candidates.map((state) => ({ ...state, weight: state.catalog.weight })),
      );
      const available = chosen.row.stock - (reserved.get(chosen.row.id) ?? 0);
      const quantity = Math.min(
        available,
        this.random.integerBetween(1, chosen.catalog.maxQuantityPerSale),
      );
      reserved.set(
        chosen.row.id,
        (reserved.get(chosen.row.id) ?? 0) + quantity,
      );
      lines.push({
        productId: chosen.row.id,
        planId: null,
        description: chosen.row.name,
        quantity,
        unitPrice: chosen.row.price,
      });
    }

    if (lines.length === 0) return null;

    // Only members already registered when the sale happens can be on it.
    const registeredMemberIds = this.activeMembers
      .filter((member) => member.createdAt.getTime() <= soldAt.getTime())
      .map((member) => member.id);
    const customerId =
      registeredMemberIds.length > 0 &&
      this.random.chance(CUSTOMER_ON_PRODUCT_SALE_PROBABILITY)
        ? this.random.pick(registeredMemberIds)
        : null;

    const sale = this.createSale({
      customerId,
      daysAgo,
      createdAt: soldAt,
      paymentType: 'CASH',
      lines,
    });
    this.addPayment(sale, sale.total, daysAgo, soldAt);

    for (const line of lines) {
      const product = this.productStates.find(
        (state) => state.row.id === line.productId,
      ).row;
      this.addInventoryMovement(
        product,
        'SALE',
        -line.quantity,
        soldAt,
        sale.id,
      );
    }
    return sale;
  }

  private cancelCounterSale(sale: SaleRow): void {
    const cancelledAt = new Date(sale.createdAt.getTime() + 20 * MINUTE_MS);
    this.cancelSale(sale, cancelledAt, CANCELLATION_REASONS.product);

    const productLines = this.dataset.saleDetails.filter(
      (line) => line.saleId === sale.id && line.productId !== null,
    );
    for (const line of productLines) {
      const product = this.productStates.find(
        (state) => state.row.id === line.productId,
      ).row;
      this.addInventoryMovement(
        product,
        'CANCELLATION',
        line.quantity,
        cancelledAt,
        sale.id,
      );
    }
  }

  // --------------------------------------------------------------------------
  // Sales and payments
  // --------------------------------------------------------------------------

  /** Sales are not generated in time order: number them at the end. */
  private numberSales(): void {
    [...this.dataset.sales]
      .sort(
        (first, second) =>
          first.createdAt.getTime() - second.createdAt.getTime(),
      )
      .forEach((sale, index) => {
        sale.saleNumber = index + 1;
      });
  }

  private createSale(params: {
    customerId: string | null;
    daysAgo: number;
    createdAt: Date;
    paymentType: SaleRow['paymentType'];
    lines: SaleLineInput[];
  }): SaleRow {
    const total = params.lines.reduce(
      (sum, line) => sum + line.quantity * line.unitPrice,
      0,
    );
    const sale: SaleRow = {
      id: this.random.uuid(),
      // Given by `numberSales` once every sale exists.
      saleNumber: 0,
      cashRegisterId: this.registerOf(params.daysAgo).id,
      userId: this.adminUserId,
      customerId: params.customerId,
      paymentType: params.paymentType,
      total,
      pendingBalance: total,
      status: params.paymentType === 'INSTALLMENTS' ? 'PENDING' : 'PAID',
      cancelledAt: null,
      cancelledById: null,
      cancellationReason: null,
      createdAt: params.createdAt,
      updatedAt: params.createdAt,
    };
    this.dataset.sales.push(sale);

    for (const line of params.lines) {
      this.dataset.saleDetails.push({
        id: this.random.uuid(),
        saleId: sale.id,
        productId: line.productId,
        planId: line.planId,
        description: line.description,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        subtotal: line.quantity * line.unitPrice,
        createdAt: params.createdAt,
        updatedAt: params.createdAt,
      });
    }
    return sale;
  }

  private addPayment(
    sale: SaleRow,
    amount: number,
    daysAgo: number,
    paidAt: Date,
  ): void {
    this.dataset.payments.push({
      id: this.random.uuid(),
      saleId: sale.id,
      cashRegisterId: this.registerOf(daysAgo).id,
      userId: this.adminUserId,
      amount,
      method: this.random.chance(CASH_PAYMENT_PROBABILITY)
        ? 'CASH'
        : 'TRANSFER',
      createdAt: paidAt,
      updatedAt: paidAt,
    });
    sale.pendingBalance -= amount;
    if (sale.pendingBalance < 0) {
      throw new Error('Seed: a sale was paid more than its total');
    }
    if (sale.pendingBalance === 0) sale.status = 'PAID';
    sale.updatedAt = paidAt;
  }

  private cancelSale(sale: SaleRow, cancelledAt: Date, reason: string): void {
    if (cancelledAt.getTime() > this.now.getTime()) {
      throw new Error('Seed: a cancellation cannot happen in the future');
    }
    const register = this.registerOf(
      this.daysAgoOf(bogotaToday(sale.createdAt)),
    );
    if (register.closedAt !== null && cancelledAt > register.closedAt) {
      throw new Error('Seed: a sale was cancelled after its register closed');
    }
    sale.status = 'CANCELLED';
    sale.cancelledAt = cancelledAt;
    sale.cancelledById = this.adminUserId;
    sale.cancellationReason = reason;
    sale.updatedAt = cancelledAt;
  }
}
