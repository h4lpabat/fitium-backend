import { APP_FILTER } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { AllExceptionsFilter } from 'src/api/interceptors/http-exception.filter';
import { AppLogger } from 'src/application/shared/app-logger';
import { FakeAppLogger } from 'src/application/shared/testing/fake-app-logger';
import { FindAllPaymentsUseCase } from 'src/application/use-cases/payment/find-all-payments.use-case';
import { FindByIdPaymentUseCase } from 'src/application/use-cases/payment/find-by-id-payment.use-case';
import { FindPaymentsBySaleUseCase } from 'src/application/use-cases/payment/find-payments-by-sale.use-case';
import { RegisterInstallmentPaymentUseCase } from 'src/application/use-cases/payment/register-installment-payment.use-case';
import { CancelSaleUseCase } from 'src/application/use-cases/sale/cancel-sale.use-case';
import { CreateCashSaleUseCase } from 'src/application/use-cases/sale/create-cash-sale.use-case';
import { CreateInstallmentsSaleUseCase } from 'src/application/use-cases/sale/create-installments-sale.use-case';
import { FindAllSalesUseCase } from 'src/application/use-cases/sale/find-all-sales.use-case';
import { FindByIdSaleUseCase } from 'src/application/use-cases/sale/find-by-id-sale.use-case';
import { Result } from 'src/shared/result';
import { configureApp, APP_CREATE_OPTIONS } from 'src/app.setup';
import { LoggingModule } from 'src/infrastructure/logging/logging.module';
import { PaymentController } from './payment.controller';
import { SaleController } from './sale.controller';

const CASH_ID = '55555555-5555-4555-8555-555555555555';
const CUSTOMER_ID = '66666666-6666-4666-8666-666666666666';
const PRODUCT_ID = '11111111-1111-4111-8111-111111111111';
const SALE_ID = '77777777-7777-4777-8777-777777777777';
const KEY = '0f8fad5b-d9cb-469f-a165-70867728950e';

const INVALID_KEY_MESSAGE =
  'El encabezado Idempotency-Key debe ser un UUID válido';

const cashBody = {
  cashRegisterId: CASH_ID,
  items: [{ productId: PRODUCT_ID, quantity: 1 }],
  paymentMethod: 'CASH',
};
const installmentsBody = {
  cashRegisterId: CASH_ID,
  customerId: CUSTOMER_ID,
  items: [{ productId: PRODUCT_ID, quantity: 1 }],
};
const paymentBody = { saleId: SALE_ID, amount: 10_000, method: 'CASH' };

/**
 * HTTP real (Nest + express + filtro global) para el encabezado
 * `Idempotency-Key` de POST /sales/cash, /sales/installments y /payments.
 */
describe('Idempotency-Key header (HTTP)', () => {
  let app: NestExpressApplication;
  const cash = jest.fn();
  const installments = jest.fn();
  const payment = jest.fn();

  beforeEach(async () => {
    cash.mockReset().mockResolvedValue(Result.ok({ id: SALE_ID }));
    installments.mockReset().mockResolvedValue(Result.ok({ id: SALE_ID }));
    payment.mockReset().mockResolvedValue(Result.ok({ payment: {} }));
    const unused = {};

    const moduleRef = await Test.createTestingModule({
      imports: [LoggingModule],
      controllers: [SaleController, PaymentController],
      providers: [
        { provide: APP_FILTER, useClass: AllExceptionsFilter },
        { provide: CreateCashSaleUseCase, useValue: { execute: cash } },
        {
          provide: CreateInstallmentsSaleUseCase,
          useValue: { execute: installments },
        },
        { provide: FindAllSalesUseCase, useValue: unused },
        { provide: FindByIdSaleUseCase, useValue: unused },
        { provide: CancelSaleUseCase, useValue: unused },
        {
          provide: RegisterInstallmentPaymentUseCase,
          useValue: { execute: payment },
        },
        { provide: FindAllPaymentsUseCase, useValue: unused },
        { provide: FindPaymentsBySaleUseCase, useValue: unused },
        { provide: FindByIdPaymentUseCase, useValue: unused },
      ],
    })
      .overrideProvider(AppLogger)
      .useValue(new FakeAppLogger())
      .compile();

    app =
      moduleRef.createNestApplication<NestExpressApplication>(
        APP_CREATE_OPTIONS,
      );
    configureApp(app);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  const routes = [
    { path: '/sales/cash', body: cashBody, useCase: () => cash },
    {
      path: '/sales/installments',
      body: installmentsBody,
      useCase: () => installments,
    },
    { path: '/payments', body: paymentBody, useCase: () => payment },
  ];

  describe.each(routes)('POST $path', ({ path, body, useCase }) => {
    it('without the header: 201 and the use case receives no key (old clients keep working)', async () => {
      const response = await request(app.getHttpServer()).post(path).send(body);

      expect(response.status).toBe(201);
      const [, input] = useCase().mock.calls[0];
      expect(input.idempotencyKey).toBeUndefined();
    });

    it('with a valid UUID: passes it to the use case normalized to lower case', async () => {
      const response = await request(app.getHttpServer())
        .post(path)
        .set('Idempotency-Key', KEY.toUpperCase())
        .send(body);

      expect(response.status).toBe(201);
      const [, input] = useCase().mock.calls[0];
      expect(input).toEqual({ ...body, idempotencyKey: KEY });
    });

    it.each([
      'not-a-uuid',
      '',
      `${KEY}, ${KEY}`,
      // Constant placeholder keys: a buggy client would silently get every
      // later sale/payment replayed instead of created.
      '00000000-0000-0000-0000-000000000000',
      'ffffffff-ffff-ffff-ffff-ffffffffffff',
      'FFFFFFFF-FFFF-FFFF-FFFF-FFFFFFFFFFFF',
    ])(
      'with an invalid key (%p): 400 with a Spanish message and the use case is not called',
      async (invalidKey) => {
        const response = await request(app.getHttpServer())
          .post(path)
          .set('Idempotency-Key', invalidKey)
          .send(body);

        expect(response.status).toBe(400);
        expect(JSON.stringify(response.body)).toContain(INVALID_KEY_MESSAGE);
        expect(useCase()).not.toHaveBeenCalled();
      },
    );
  });

  // P2: replaying a key originally used with CARD. The body schema only
  // accepts CASH|TRANSFER, so the request is rejected with 400 before the use
  // case (and its idempotency lookup) runs: the stored sale/payment is not
  // returned. Accepted because keys are short-lived client retries.
  it.each([
    { path: '/sales/cash', body: { ...cashBody, paymentMethod: 'CARD' } },
    {
      path: '/sales/installments',
      body: {
        ...installmentsBody,
        initialPayment: { amount: 10_000, method: 'CARD' },
      },
    },
    { path: '/payments', body: { ...paymentBody, method: 'CARD' } },
  ])(
    'POST $path with a valid key and CARD: 400 before the idempotency lookup',
    async ({ path, body }) => {
      const response = await request(app.getHttpServer())
        .post(path)
        .set('Idempotency-Key', KEY)
        .send(body);

      expect(response.status).toBe(400);
      expect(cash).not.toHaveBeenCalled();
      expect(installments).not.toHaveBeenCalled();
      expect(payment).not.toHaveBeenCalled();
    },
  );

  it('CORS preflight allows the Idempotency-Key header', async () => {
    const response = await request(app.getHttpServer())
      .options('/sales/cash')
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'POST')
      .set(
        'Access-Control-Request-Headers',
        'authorization,content-type,idempotency-key',
      );

    expect(response.status).toBe(204);
    expect(
      String(response.headers['access-control-allow-headers']).toLowerCase(),
    ).toContain('idempotency-key');
  });
});
