import { Customer } from 'src/domain/entities/customer.entity';
import { Membership } from 'src/domain/entities/membership.entity';
import { bogotaToday } from 'src/shared/bogota-date';
import {
  ColombianGymDataset,
  buildColombianGymDataset,
} from './colombian-gym-dataset';

const ADMIN_USER_ID = '6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b';
// 2026-12-13 15:30 in Bogota (UTC-5).
const NOW = new Date('2026-12-13T20:30:00.000Z');
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function build(now: Date = NOW, randomSeed = 2026): ColombianGymDataset {
  return buildColombianGymDataset({
    now,
    adminUserId: ADMIN_USER_ID,
    randomSeed,
  });
}

function isActiveOn(
  membership: { startDate: Date; endDate: Date; status: string },
  today: Date,
): boolean {
  return (
    membership.status === 'ACTIVE' &&
    membership.startDate.getTime() <= today.getTime() &&
    today.getTime() < membership.endDate.getTime()
  );
}

describe('buildColombianGymDataset', () => {
  const dataset = build();
  const today = bogotaToday(NOW);

  it('is deterministic for the same seed and clock', () => {
    expect(build()).toEqual(dataset);
  });

  it('numbers the sales from 1 without gaps, in chronological order', () => {
    const chronological = [...dataset.sales].sort(
      (first, second) => first.saleNumber - second.saleNumber,
    );

    expect(chronological.map((sale) => sale.saleNumber)).toEqual(
      dataset.sales.map((_sale, index) => index + 1),
    );
    for (let i = 1; i < chronological.length; i += 1) {
      expect(chronological[i].createdAt.getTime()).toBeGreaterThanOrEqual(
        chronological[i - 1].createdAt.getTime(),
      );
    }
  });

  it('numbers the cash registers from 1 without gaps, in opening order', () => {
    const byOpening = [...dataset.cashRegisters].sort(
      (first, second) => first.openedAt.getTime() - second.openedAt.getTime(),
    );

    expect(byOpening.map((register) => register.registerNumber)).toEqual(
      byOpening.map((_register, index) => index + 1),
    );
  });

  it('simulates exactly 15 members with a current active membership', () => {
    const activeCustomerIds = new Set(
      dataset.memberships
        .filter((membership) => isActiveOn(membership, today))
        .map((membership) => membership.customerId),
    );

    expect(activeCustomerIds.size).toBe(15);
  });

  it('never gives a member two active memberships at the same time', () => {
    const activeByCustomer = new Map<string, number>();
    for (const membership of dataset.memberships) {
      if (membership.status !== 'ACTIVE') continue;
      activeByCustomer.set(
        membership.customerId,
        (activeByCustomer.get(membership.customerId) ?? 0) + 1,
      );
    }

    expect(Math.max(...activeByCustomer.values())).toBe(1);
  });

  it('includes former members with expired memberships and one cancelled membership', () => {
    const expired = dataset.memberships.filter(
      (membership) => membership.status === 'EXPIRED',
    );
    const cancelled = dataset.memberships.filter(
      (membership) => membership.status === 'CANCELLED',
    );

    expect(expired.length).toBeGreaterThanOrEqual(3);
    expect(cancelled).toHaveLength(1);
    for (const membership of expired) {
      expect(membership.endDate.getTime()).toBeLessThanOrEqual(today.getTime());
    }
  });

  it('stores memberships with the same end date the domain would compute', () => {
    const plansById = new Map(
      dataset.membershipPlans.map((plan) => [plan.id, plan]),
    );

    for (const membership of dataset.memberships) {
      const plan = plansById.get(membership.planId);
      const domainMembership = Membership.create({
        customerId: membership.customerId,
        planId: membership.planId,
        saleId: membership.saleId,
        startDate: membership.startDate,
        durationDays: plan.durationDays,
        durationMonths: plan.durationMonths,
      });

      expect(domainMembership.isSuccess()).toBe(true);
      expect(domainMembership.getValue().endDate).toEqual(membership.endDate);
    }
  });

  it('creates every customer with data the domain accepts (Colombian mobile, valid names and email)', () => {
    for (const customer of dataset.customers) {
      const created = Customer.create({
        firstName: customer.firstName,
        lastName: customer.lastName,
        email: customer.email,
        phone: customer.phone,
      });

      expect(created.isSuccess()).toBe(true);
      if (customer.phone !== null) {
        expect(customer.phone).toMatch(/^3\d{9}$/);
      }
      if (customer.email !== null) {
        expect(customer.email).toMatch(/@example\.(com|co|net|org)$/);
      }
    }
  });

  it('never repeats a customer email', () => {
    const emails = dataset.customers
      .map((customer) => customer.email)
      .filter((email) => email !== null);

    expect(new Set(emails).size).toBe(emails.length);
  });

  it('uses valid v4 UUIDs for every id', () => {
    const allIds = [
      ...dataset.categories,
      ...dataset.products,
      ...dataset.membershipPlans,
      ...dataset.customers,
      ...dataset.cashRegisters,
      ...dataset.sales,
      ...dataset.saleDetails,
      ...dataset.memberships,
      ...dataset.payments,
      ...dataset.inventoryMovements,
    ].map((row) => row.id);

    for (const id of allIds) {
      expect(id).toMatch(UUID_PATTERN);
    }
    expect(new Set(allIds).size).toBe(allIds.length);
  });

  it('records every action under the administrator', () => {
    for (const sale of dataset.sales) {
      expect(sale.userId).toBe(ADMIN_USER_ID);
    }
    for (const payment of dataset.payments) {
      expect(payment.userId).toBe(ADMIN_USER_ID);
    }
    for (const register of dataset.cashRegisters) {
      expect(register.openedById).toBe(ADMIN_USER_ID);
    }
    for (const movement of dataset.inventoryMovements) {
      expect(movement.userId).toBe(ADMIN_USER_ID);
    }
  });

  it('keeps every amount as whole Colombian pesos', () => {
    const amounts = [
      ...dataset.products.map((product) => product.price),
      ...dataset.membershipPlans.map((plan) => plan.price),
      ...dataset.sales.map((sale) => sale.total),
      ...dataset.payments.map((payment) => payment.amount),
    ];

    for (const amount of amounts) {
      expect(Number.isInteger(amount)).toBe(true);
      expect(amount).toBeGreaterThan(0);
    }
  });

  it('builds sale lines that add up and are either a product or a plan', () => {
    for (const sale of dataset.sales) {
      const lines = dataset.saleDetails.filter(
        (detail) => detail.saleId === sale.id,
      );

      expect(lines.length).toBeGreaterThan(0);
      for (const line of lines) {
        expect((line.productId === null) !== (line.planId === null)).toBe(true);
        expect(line.subtotal).toBe(line.quantity * line.unitPrice);
      }
      expect(sale.total).toBe(
        lines.reduce((sum, line) => sum + line.subtotal, 0),
      );
    }
  });

  it('keeps payments consistent with the sale balance and status', () => {
    for (const sale of dataset.sales) {
      const paid = dataset.payments
        .filter((payment) => payment.saleId === sale.id)
        .reduce((sum, payment) => sum + payment.amount, 0);

      expect(paid).toBe(sale.total - sale.pendingBalance);
      if (sale.paymentType === 'CASH') {
        expect(sale.pendingBalance).toBe(0);
      }
      if (sale.status === 'PENDING') {
        expect(sale.paymentType).toBe('INSTALLMENTS');
        expect(sale.pendingBalance).toBeGreaterThan(0);
      }
      if (sale.status === 'PAID') {
        expect(sale.pendingBalance).toBe(0);
      }
      if (sale.status === 'CANCELLED') {
        expect(sale.cancelledAt).not.toBeNull();
        expect(sale.cancelledById).toBe(ADMIN_USER_ID);
        expect(sale.cancellationReason.length).toBeGreaterThanOrEqual(3);
      } else {
        expect(sale.cancelledAt).toBeNull();
        expect(sale.cancelledById).toBeNull();
        expect(sale.cancellationReason).toBeNull();
      }
    }
  });

  it('only uses payment methods accepted for new payments (cash and transfer)', () => {
    const methods = new Set(dataset.payments.map((payment) => payment.method));

    expect([...methods].sort()).toEqual(['CASH', 'TRANSFER']);
  });

  it('includes an installment sale still pending and a cancelled sale', () => {
    expect(dataset.sales.some((sale) => sale.status === 'PENDING')).toBe(true);
    expect(dataset.sales.some((sale) => sale.status === 'CANCELLED')).toBe(
      true,
    );
  });

  it('links every membership to a sale of that plan for that customer', () => {
    for (const membership of dataset.memberships) {
      const sale = dataset.sales.find(
        (candidate) => candidate.id === membership.saleId,
      );
      const planLine = dataset.saleDetails.find(
        (detail) =>
          detail.saleId === membership.saleId &&
          detail.planId === membership.planId,
      );

      expect(sale.customerId).toBe(membership.customerId);
      expect(planLine).toBeDefined();
      expect(membership.status === 'CANCELLED').toBe(
        sale.status === 'CANCELLED',
      );
    }
  });

  it('never sells to a customer before that customer was registered', () => {
    for (let randomSeed = 1; randomSeed <= 25; randomSeed += 1) {
      const generated = build(NOW, randomSeed);
      const registeredAt = new Map(
        generated.customers.map((customer) => [
          customer.id,
          customer.createdAt.getTime(),
        ]),
      );

      const salesBeforeRegistration = generated.sales.filter(
        (sale) =>
          sale.customerId !== null &&
          sale.createdAt.getTime() < registeredAt.get(sale.customerId),
      );

      expect(salesBeforeRegistration).toEqual([]);
    }
  });

  it('keeps at most one open cash register, opened today', () => {
    const openRegisters = dataset.cashRegisters.filter(
      (register) => register.status === 'OPEN',
    );

    expect(openRegisters).toHaveLength(1);
    expect(bogotaToday(openRegisters[0].openedAt)).toEqual(today);
    expect(openRegisters[0].closedAt).toBeNull();
    expect(openRegisters[0].expectedAmount).toBeNull();
  });

  it('closes past registers with the expected amount the app would compute', () => {
    const cancelledSaleIds = new Set(
      dataset.sales
        .filter((sale) => sale.status === 'CANCELLED')
        .map((sale) => sale.id),
    );

    for (const register of dataset.cashRegisters) {
      if (register.status !== 'CLOSED') continue;
      const cashPayments = dataset.payments
        .filter(
          (payment) =>
            payment.cashRegisterId === register.id &&
            payment.method === 'CASH' &&
            !cancelledSaleIds.has(payment.saleId),
        )
        .reduce((sum, payment) => sum + payment.amount, 0);

      expect(register.expectedAmount).toBe(
        register.initialAmount + cashPayments,
      );
      expect(register.closedById).toBe(ADMIN_USER_ID);
      expect(register.countedAmount).not.toBeNull();
      expect(register.closedAt.getTime()).toBeGreaterThan(
        register.openedAt.getTime(),
      );
    }
  });

  it('places every sale and payment inside the open window of its cash register', () => {
    const registersById = new Map(
      dataset.cashRegisters.map((register) => [register.id, register]),
    );
    const timedRows = [...dataset.sales, ...dataset.payments];

    for (const row of timedRows) {
      const register = registersById.get(row.cashRegisterId);
      const closesAt = register.closedAt ?? NOW;

      expect(row.createdAt.getTime()).toBeGreaterThanOrEqual(
        register.openedAt.getTime(),
      );
      expect(row.createdAt.getTime()).toBeLessThanOrEqual(closesAt.getTime());
    }
  });

  it('never registers anything in the future', () => {
    const timestamps = [
      ...dataset.customers.map((row) => row.createdAt),
      ...dataset.cashRegisters.map((row) => row.openedAt),
      ...dataset.sales.map((row) => row.createdAt),
      ...dataset.payments.map((row) => row.createdAt),
      ...dataset.inventoryMovements.map((row) => row.createdAt),
    ];

    for (const timestamp of timestamps) {
      expect(timestamp.getTime()).toBeLessThanOrEqual(NOW.getTime());
    }
  });

  it('keeps each product stock equal to its movement ledger and never negative', () => {
    for (const product of dataset.products) {
      const movements = dataset.inventoryMovements
        .filter((movement) => movement.productId === product.id)
        .sort(
          (left, right) => left.createdAt.getTime() - right.createdAt.getTime(),
        );

      let running = 0;
      for (const movement of movements) {
        running += movement.quantity;
        expect(running).toBeGreaterThanOrEqual(0);
      }
      expect(product.stock).toBe(running);
    }
  });

  it('records one sale movement per product line, reversed when the sale is cancelled', () => {
    for (const line of dataset.saleDetails) {
      if (line.productId === null) continue;
      const saleMovements = dataset.inventoryMovements.filter(
        (movement) =>
          movement.saleId === line.saleId &&
          movement.productId === line.productId &&
          movement.type === 'SALE',
      );

      expect(saleMovements).toHaveLength(1);
      expect(saleMovements[0].quantity).toBe(-line.quantity);
    }

    const cancelledProductSales = dataset.sales.filter(
      (sale) =>
        sale.status === 'CANCELLED' &&
        dataset.saleDetails.some(
          (line) => line.saleId === sale.id && line.productId !== null,
        ),
    );
    for (const sale of cancelledProductSales) {
      expect(
        dataset.inventoryMovements.some(
          (movement) =>
            movement.saleId === sale.id && movement.type === 'CANCELLATION',
        ),
      ).toBe(true);
    }
  });

  it('leaves some products running low so the stock alerts have something to show', () => {
    const lowStock = dataset.products.filter(
      (product) => product.isActive && product.stock <= 5,
    );

    expect(lowStock.length).toBeGreaterThanOrEqual(2);
  });

  it.each([
    ['end of month', '2027-01-31T23:00:00.000Z'],
    ['leap day', '2028-02-29T14:00:00.000Z'],
    ['last minute of the day in Bogota', '2027-03-01T04:59:00.000Z'],
    ['new year', '2027-01-01T05:00:00.000Z'],
  ])('builds 15 active members for any seed on the %s', (_label, iso) => {
    const clock = new Date(iso);
    const clockToday = bogotaToday(clock);

    for (let randomSeed = 1; randomSeed <= 25; randomSeed += 1) {
      const generated = build(clock, randomSeed);
      const activeCustomers = new Set(
        generated.memberships
          .filter((membership) => isActiveOn(membership, clockToday))
          .map((membership) => membership.customerId),
      );

      expect(activeCustomers.size).toBe(15);
      for (const membership of generated.memberships) {
        if (membership.status === 'EXPIRED') {
          expect(membership.endDate.getTime()).toBeLessThanOrEqual(
            clockToday.getTime(),
          );
        }
      }
      for (const product of generated.products) {
        expect(product.stock).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('still produces a valid day when run right after midnight in Bogota', () => {
    // 00:10 in Bogota: almost nothing can have happened today yet.
    const earlyNow = new Date('2026-12-14T05:10:00.000Z');
    const earlyDataset = build(earlyNow);

    for (const sale of earlyDataset.sales) {
      expect(sale.createdAt.getTime()).toBeLessThanOrEqual(earlyNow.getTime());
    }
    const openRegisters = earlyDataset.cashRegisters.filter(
      (register) => register.status === 'OPEN',
    );
    expect(openRegisters).toHaveLength(1);
    expect(openRegisters[0].openedAt.getTime()).toBeLessThanOrEqual(
      earlyNow.getTime(),
    );
  });
});
