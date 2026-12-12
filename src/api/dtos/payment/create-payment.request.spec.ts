import { CreatePaymentSchema } from './create-payment.request';

const SALE_ID = '77777777-7777-4777-8777-777777777777';

const payment = (body: Record<string, unknown>) =>
  CreatePaymentSchema.safeParse({
    saleId: SALE_ID,
    amount: 10_000,
    method: 'CASH',
    ...body,
  });

describe('CreatePaymentSchema (zod)', () => {
  it('accepts only CASH or TRANSFER as the payment method', () => {
    expect(payment({ method: 'CASH' }).success).toBe(true);
    expect(payment({ method: 'TRANSFER' }).success).toBe(true);
    expect(payment({ method: 'CARD' }).success).toBe(false);
    expect(payment({ method: 'BITCOIN' }).success).toBe(false);
  });
});

describe('CreatePaymentSchema: payment method message (zod)', () => {
  it('CARD: plain Spanish message without raw codes', () => {
    const result = payment({ method: 'CARD' });

    expect(result.success).toBe(false);
    const messages = result.error?.issues.map((issue) => issue.message);
    expect(messages).toEqual([
      'Solo se aceptan pagos en efectivo o transferencia',
    ]);
  });
});
