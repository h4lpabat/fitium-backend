import {
  CreateCashSaleSchema,
  CreateInstallmentsSaleSchema,
} from './create-sale.request';

const CASH_ID = '55555555-5555-4555-8555-555555555555';
const CUSTOMER_ID = '66666666-6666-4666-8666-666666666666';
const P1 = '11111111-1111-4111-8111-111111111111';
const PLAN = '44444444-4444-4444-8444-444444444441';
const PLAN_2 = '44444444-4444-4444-8444-444444444442';

const cash = (body: Record<string, unknown>) =>
  CreateCashSaleSchema.safeParse({
    cashRegisterId: CASH_ID,
    paymentMethod: 'CASH',
    ...body,
  });

describe('Esquemas de venta con planes (zod)', () => {
  it('acepta venta mixta producto + plan con cliente', () => {
    const parsed = cash({
      customerId: CUSTOMER_ID,
      items: [{ productId: P1, quantity: 2 }, { planId: PLAN }],
    });
    expect(parsed.success).toBe(true);
    expect(parsed.data?.items).toEqual([
      { productId: P1, quantity: 2 },
      { planId: PLAN, quantity: 1 },
    ]);
  });

  it('plan con cantidad 1 explícita es válido; otra cantidad no', () => {
    expect(
      cash({ customerId: CUSTOMER_ID, items: [{ planId: PLAN, quantity: 1 }] })
        .success,
    ).toBe(true);
    expect(
      cash({ customerId: CUSTOMER_ID, items: [{ planId: PLAN, quantity: 2 }] })
        .success,
    ).toBe(false);
  });

  it('contado con plan exige customerId', () => {
    expect(cash({ items: [{ planId: PLAN }] }).success).toBe(false);
    expect(cash({ items: [{ productId: P1, quantity: 1 }] }).success).toBe(
      true,
    );
  });

  it('rechaza una línea con producto y plan a la vez, o sin ninguno', () => {
    expect(
      cash({
        customerId: CUSTOMER_ID,
        items: [{ productId: P1, planId: PLAN, quantity: 1 }],
      }).success,
    ).toBe(false);
    expect(cash({ items: [{ quantity: 1 }] }).success).toBe(false);
  });

  it('rechaza más de un plan (repetido o distinto)', () => {
    for (const items of [
      [{ planId: PLAN }, { planId: PLAN.toUpperCase() }],
      [{ planId: PLAN }, { planId: PLAN_2 }],
    ]) {
      expect(cash({ customerId: CUSTOMER_ID, items }).success).toBe(false);
    }
  });

  it('producto sigue exigiendo cantidad', () => {
    expect(cash({ items: [{ productId: P1 }] }).success).toBe(false);
  });

  it('a plazos acepta plan', () => {
    expect(
      CreateInstallmentsSaleSchema.safeParse({
        cashRegisterId: CASH_ID,
        customerId: CUSTOMER_ID,
        items: [{ planId: PLAN }],
      }).success,
    ).toBe(true);
  });

  it('accepts only CASH or TRANSFER as the payment method', () => {
    const items = [{ productId: P1, quantity: 1 }];

    expect(cash({ items, paymentMethod: 'CASH' }).success).toBe(true);
    expect(cash({ items, paymentMethod: 'TRANSFER' }).success).toBe(true);
    expect(cash({ items, paymentMethod: 'CARD' }).success).toBe(false);
  });
});

describe('Sale schemas: payment method message (zod)', () => {
  const METHOD_MESSAGE = 'Solo se aceptan pagos en efectivo o transferencia';
  const items = [{ productId: P1, quantity: 1 }];

  it('cash sale with CARD: plain Spanish message without raw codes', () => {
    const result = cash({ items, paymentMethod: 'CARD' });

    expect(result.success).toBe(false);
    const messages = result.error?.issues.map((issue) => issue.message);
    expect(messages).toEqual([METHOD_MESSAGE]);
  });

  it('installments sale with a CARD initial payment: same message', () => {
    const result = CreateInstallmentsSaleSchema.safeParse({
      cashRegisterId: CASH_ID,
      customerId: CUSTOMER_ID,
      items,
      initialPayment: { amount: 10_000, method: 'CARD' },
    });

    expect(result.success).toBe(false);
    const messages = result.error?.issues.map((issue) => issue.message);
    expect(messages).toEqual([METHOD_MESSAGE]);
  });
});
