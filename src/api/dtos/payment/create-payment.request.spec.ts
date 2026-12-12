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
  it('solo acepta efectivo o transferencia como medio de pago', () => {
    expect(payment({ method: 'CASH' }).success).toBe(true);
    expect(payment({ method: 'TRANSFER' }).success).toBe(true);
    expect(payment({ method: 'CARD' }).success).toBe(false);
    expect(payment({ method: 'BITCOIN' }).success).toBe(false);
  });
});
