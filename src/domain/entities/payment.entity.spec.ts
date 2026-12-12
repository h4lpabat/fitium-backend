import { MAX_COP_AMOUNT } from '../value-objects/money.vo';
import { Payment } from './payment.entity';
import { PaymentMethodEnum } from './sale.entity';

const SALE_ID = '77777777-7777-4777-8777-777777777777';
const CASH_ID = '55555555-5555-4555-8555-555555555555';
const USER_ID = '22222222-2222-4222-8222-222222222222';

function props(overrides: Record<string, unknown> = {}) {
  return {
    saleId: SALE_ID,
    cashRegisterId: CASH_ID,
    userId: USER_ID,
    amount: 10_000,
    method: PaymentMethodEnum.CASH,
    ...overrides,
  } as Parameters<typeof Payment.create>[0];
}

describe('Payment entity', () => {
  it('crea un pago válido sin id ni fechas y normaliza los UUID', () => {
    const result = Payment.create(
      props({ saleId: `  ${SALE_ID.toUpperCase()} ` }),
    );

    expect(result.isSuccess()).toBe(true);
    const payment = result.getValue();
    expect(payment.id).toBeNull();
    expect(payment.isPersisted()).toBe(false);
    expect(payment.saleId).toBe(SALE_ID);
    expect(payment.amount).toBe(10_000);
    expect(payment.method).toBe(PaymentMethodEnum.CASH);
    expect(payment.createdAt).toBeNull();
  });

  it('acepta los límites 1 y MAX_COP_AMOUNT', () => {
    expect(Payment.create(props({ amount: 1 })).isSuccess()).toBe(true);
    expect(Payment.create(props({ amount: MAX_COP_AMOUNT })).isSuccess()).toBe(
      true,
    );
  });

  it.each([
    ['cero', 0],
    ['negativo', -5],
    ['con centavos', 100.5],
    ['por encima del máximo', MAX_COP_AMOUNT + 1],
    ['NaN', Number.NaN],
    ['infinito', Number.POSITIVE_INFINITY],
    ['texto', '1000'],
  ])('rechaza un monto %s', (_label, amount) => {
    const result = Payment.create(props({ amount }));

    expect(result.isFailure()).toBe(true);
    expect(result.getError().code).toBe('INVALID_AMOUNT');
  });

  it.each(['saleId', 'cashRegisterId', 'userId'])(
    'rechaza %s que no es un UUID',
    (field) => {
      const result = Payment.create(props({ [field]: 'no-es-uuid' }));

      expect(result.isFailure()).toBe(true);
      expect(result.getError().code).toBe('VALIDATION');
      expect(result.getError().details).toEqual({ field });
    },
  );

  it('rechaza un id que no es texto', () => {
    const result = Payment.create(props({ userId: 123 }));

    expect(result.isFailure()).toBe(true);
    expect(result.getError().code).toBe('VALIDATION');
  });

  it('rechaza un medio de pago desconocido', () => {
    const result = Payment.create(props({ method: 'BITCOIN' }));

    expect(result.isFailure()).toBe(true);
    expect(result.getError().code).toBe('VALIDATION');
  });

  it('fromPersistence reconstruye y devuelve copias de las fechas', () => {
    const createdAt = new Date('2026-01-01T10:00:00.000Z');
    const payment = Payment.fromPersistence({
      id: '88888888-8888-4888-8888-888888888888',
      saleId: SALE_ID,
      cashRegisterId: CASH_ID,
      userId: USER_ID,
      amount: 5_000,
      method: PaymentMethodEnum.TRANSFER,
      createdAt,
      updatedAt: createdAt,
    });

    expect(payment.isPersisted()).toBe(true);
    const copy = payment.createdAt as Date;
    copy.setFullYear(2000);
    expect(payment.createdAt?.toISOString()).toBe(createdAt.toISOString());
  });
});

describe('Payment entity: accepted methods for new payments', () => {
  it.each([PaymentMethodEnum.CASH, PaymentMethodEnum.TRANSFER])(
    'create accepts %s',
    (method) => {
      const result = Payment.create(props({ method }));

      expect(result.isSuccess()).toBe(true);
      expect(result.getValue().method).toBe(method);
    },
  );

  it('create rejects CARD with PAYMENT_METHOD_NOT_ACCEPTED and a Spanish message', () => {
    const result = Payment.create(props({ method: PaymentMethodEnum.CARD }));

    expect(result.isFailure()).toBe(true);
    const error = result.getError();
    expect(error.code).toBe('PAYMENT_METHOD_NOT_ACCEPTED');
    expect(error.message).toBe(
      'Solo se aceptan pagos en efectivo o transferencia',
    );
    expect(error.details).toEqual({
      field: 'method',
      received: PaymentMethodEnum.CARD,
      accepted: [PaymentMethodEnum.CASH, PaymentMethodEnum.TRANSFER],
    });
  });

  it('fromPersistence still rehydrates a historical CARD payment', () => {
    const createdAt = new Date('2025-06-01T10:00:00.000Z');

    const payment = Payment.fromPersistence({
      id: '88888888-8888-4888-8888-888888888888',
      saleId: SALE_ID,
      cashRegisterId: CASH_ID,
      userId: USER_ID,
      amount: 5_000,
      method: PaymentMethodEnum.CARD,
      createdAt,
      updatedAt: createdAt,
    });

    expect(payment.method).toBe(PaymentMethodEnum.CARD);
    expect(payment.amount).toBe(5_000);
  });
});
