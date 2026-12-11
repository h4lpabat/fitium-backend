import { Payment } from 'src/domain/entities/payment.entity';
import { PaymentMethodEnum } from 'src/domain/entities/sale.entity';
import { Prisma } from 'src/generated/prisma/client';
import { PrismaService } from 'src/prisma/prisma.service';
import { PrismaPaymentRepository } from './prisma-payment.repository';

const SALE_ID = '77777777-7777-4777-8777-777777777777';
const CASH_ID = '55555555-5555-4555-8555-555555555555';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const PAYMENT_ID = '88888888-8888-4888-8888-888888888888';
const KEY = '0f8fad5b-d9cb-469f-a165-70867728950e';

function paymentRecord(data: Record<string, unknown> = {}) {
  return {
    id: PAYMENT_ID,
    saleId: SALE_ID,
    cashRegisterId: CASH_ID,
    userId: USER_ID,
    amount: 20_000,
    method: 'CASH',
    idempotencyKey: KEY,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...data,
  };
}

function newPayment(): Payment {
  return Payment.create({
    saleId: SALE_ID,
    cashRegisterId: CASH_ID,
    userId: USER_ID,
    amount: 20_000,
    method: PaymentMethodEnum.CASH,
  }).getValue();
}

describe('PrismaPaymentRepository: idempotency key', () => {
  it('create writes the key (payments.idempotency_key)', async () => {
    const create = jest.fn<
      Promise<ReturnType<typeof paymentRecord>>,
      [{ data: Record<string, unknown> }]
    >(async () => paymentRecord());
    const repository = new PrismaPaymentRepository({
      payment: { create },
    } as unknown as PrismaService);

    const result = await repository.create(newPayment(), KEY);

    expect(create.mock.calls[0][0].data.idempotencyKey).toBe(KEY);
    expect(result.getValue().id).toBe(PAYMENT_ID);
  });

  it('create without a key writes NULL', async () => {
    const create = jest.fn<
      Promise<ReturnType<typeof paymentRecord>>,
      [{ data: Record<string, unknown> }]
    >(async () => paymentRecord({ idempotencyKey: null }));
    const repository = new PrismaPaymentRepository({
      payment: { create },
    } as unknown as PrismaService);

    await repository.create(newPayment());

    expect(create.mock.calls[0][0].data.idempotencyKey).toBeNull();
  });

  it('create: P2002 on idempotency_key -> DUPLICATE with the field in meta', async () => {
    const create = jest.fn(async () => {
      throw new Prisma.PrismaClientKnownRequestError(
        'Unique constraint failed on the fields: (`idempotency_key`)',
        {
          code: 'P2002',
          clientVersion: 'test',
          meta: { target: ['idempotency_key'] },
        },
      );
    });
    const repository = new PrismaPaymentRepository({
      payment: { create },
    } as unknown as PrismaService);

    const result = await repository.create(newPayment(), KEY);

    expect(result.isFailure()).toBe(true);
    expect(result.getError().code).toBe('DUPLICATE');
    expect(result.getError().meta?.field).toBe('idempotency_key');
  });

  it('findByIdempotencyKey: unique lookup by key, mapped to the domain', async () => {
    const findUnique = jest.fn(async () => paymentRecord());
    const repository = new PrismaPaymentRepository({
      payment: { findUnique },
    } as unknown as PrismaService);

    const result = await repository.findByIdempotencyKey(KEY.toUpperCase());

    expect(findUnique).toHaveBeenCalledWith({
      where: { idempotencyKey: KEY },
    });
    expect(result.getValue()?.id).toBe(PAYMENT_ID);
    expect(result.getValue()?.method).toBe(PaymentMethodEnum.CASH);
  });

  it('findByIdempotencyKey: no payment -> null', async () => {
    const findUnique = jest.fn(async () => null);
    const repository = new PrismaPaymentRepository({
      payment: { findUnique },
    } as unknown as PrismaService);

    const result = await repository.findByIdempotencyKey(KEY);

    expect(result.isSuccess()).toBe(true);
    expect(result.getValue()).toBeNull();
  });

  it('findByIdempotencyKey: malformed key -> VALIDATION without querying', async () => {
    const findUnique = jest.fn();
    const repository = new PrismaPaymentRepository({
      payment: { findUnique },
    } as unknown as PrismaService);

    const result = await repository.findByIdempotencyKey('not-a-uuid');

    expect(result.isFailure()).toBe(true);
    expect(result.getError().code).toBe('VALIDATION');
    expect(findUnique).not.toHaveBeenCalled();
  });
});
