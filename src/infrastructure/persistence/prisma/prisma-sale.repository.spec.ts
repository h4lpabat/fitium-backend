import {
  PaymentMethodEnum,
  PaymentTypeEnum,
  Sale,
  SaleStatusEnum,
} from 'src/domain/entities/sale.entity';
import { PrismaService } from 'src/prisma/prisma.service';
import { PrismaSaleRepository } from './prisma-sale.repository';

const CASH_ID = '55555555-5555-4555-8555-555555555555';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const CUSTOMER_ID = '66666666-6666-4666-8666-666666666666';
const PRODUCT_ID = '11111111-1111-4111-8111-111111111111';
const SALE_ID = '77777777-7777-4777-8777-777777777777';

describe('PrismaSaleRepository.register', () => {
  it('crea cabecera, detalle y pagos en un único create anidado y mapea el status', async () => {
    const create = jest.fn(async ({ data }) => ({
      id: SALE_ID,
      cashRegisterId: data.cashRegisterId,
      userId: data.userId,
      customerId: data.customerId,
      paymentType: data.paymentType,
      total: data.total,
      pendingBalance: data.pendingBalance,
      status: data.status,
      createdAt: new Date(),
      updatedAt: new Date(),
      cancelledAt: null,
      cancelledById: null,
      cancellationReason: null,
    }));
    const repository = new PrismaSaleRepository({
      sale: { create },
    } as unknown as PrismaService);

    const sale = Sale.create({
      cashRegisterId: CASH_ID,
      userId: USER_ID,
      customerId: CUSTOMER_ID,
      paymentType: PaymentTypeEnum.INSTALLMENTS,
      total: 100_000,
      pendingBalance: 70_000,
      status: SaleStatusEnum.PENDING,
    }).getValue();

    const result = await repository.register(
      sale,
      [
        {
          productId: PRODUCT_ID,
          description: 'Proteina',
          quantity: 1,
          unitPrice: 100_000,
          subtotal: 100_000,
        },
      ],
      [
        {
          cashRegisterId: CASH_ID,
          userId: USER_ID,
          amount: 30_000,
          method: PaymentMethodEnum.CARD,
        },
      ],
    );

    const data = create.mock.calls[0][0].data;
    expect(data.total).toBe(100_000);
    expect(data.pendingBalance).toBe(70_000);
    expect(data.details).toEqual({
      create: [
        {
          productId: PRODUCT_ID,
          description: 'Proteina',
          quantity: 1,
          unitPrice: 100_000,
          subtotal: 100_000,
        },
      ],
    });
    expect(data.payments).toEqual({
      create: [
        {
          cashRegisterId: CASH_ID,
          userId: USER_ID,
          amount: 30_000,
          method: 'CARD',
        },
      ],
    });

    // I-03: el status sale del mapa de estados, no del de tipo de pago.
    const saved = result.getValue();
    expect(saved.status).toBe(SaleStatusEnum.PENDING);
    expect(saved.paymentType).toBe(PaymentTypeEnum.INSTALLMENTS);
  });
});
