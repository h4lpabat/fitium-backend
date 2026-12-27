import { SaleErrorCode } from 'src/application/errors/sale-error-codes';
import {
  UnitOfWork,
  UnitOfWorkRepositories,
} from 'src/application/shared/unit-of-work';
import {
  CashRegister,
  CashRegisterStatusEnum,
} from 'src/domain/entities/cash-register.entity';
import { Membership } from 'src/domain/entities/membership.entity';
import { Payment } from 'src/domain/entities/payment.entity';
import { SaleItem } from 'src/domain/entities/sale-item.entity';
import {
  PaymentMethodEnum,
  PaymentTypeEnum,
  Sale,
  SaleStatusEnum,
} from 'src/domain/entities/sale.entity';
import { User } from 'src/domain/entities/user.entity';
import { MembershipStatusEnum } from 'src/domain/enums/membership-status.enum';
import { RepositoryError } from 'src/domain/errors/repository.error';
import { Result } from 'src/shared/result';
import { FindAllSalesUseCase } from './find-all-sales.use-case';
import { FindByIdSaleUseCase } from './find-by-id-sale.use-case';

const SALE_ID = '77777777-7777-4777-8777-777777777777';
const CASH_ID = '55555555-5555-4555-8555-555555555555';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const CUSTOMER_ID = '66666666-6666-4666-8666-666666666666';
const PLAN_ID = '44444444-4444-4444-8444-444444444441';
const ITEM_ID = '33333333-3333-4333-8333-333333333333';
const PAYMENT_ID = '99999999-9999-4999-8999-999999999991';
const MEMBERSHIP_ID = '99999999-9999-4999-8999-999999999992';
/** 2026-11-14 en Bogotá. */
const NOW = new Date('2026-11-14T15:00:00.000Z');

const ok = <T>(value: T) => Result.ok<T, RepositoryError>(value);

function makeSale(cancelledById: string | null = null): Sale {
  return Sale.fromPersistence({
    id: SALE_ID,
    saleNumber: 45,
    cashRegisterId: CASH_ID,
    userId: USER_ID,
    customerId: CUSTOMER_ID,
    paymentType: PaymentTypeEnum.INSTALLMENTS,
    total: 80_000,
    pendingBalance: 50_000,
    status: SaleStatusEnum.PENDING,
    createdAt: NOW,
    updatedAt: NOW,
    cancelledAt: null,
    cancelledById,
    cancellationReason: null,
  });
}

const CANCELLER_ID = '88888888-8888-4888-8888-888888888888';
const USER_NAMES = new Map([
  [USER_ID, 'Ana Pérez'],
  [CANCELLER_ID, 'Luis Gómez'],
]);

class FakeUnitOfWork extends UnitOfWork {
  constructor(private readonly repos: UnitOfWorkRepositories) {
    super();
  }

  async execute<T>(
    work: (repos: UnitOfWorkRepositories) => Promise<T>,
  ): Promise<Result<T, Error>> {
    try {
      return Result.ok(await work(this.repos));
    } catch (error) {
      return Result.fail(error as Error);
    }
  }
}

function setup() {
  const repos = {
    userRepository: {
      findById: jest.fn(async (id: string) => {
        const name = USER_NAMES.get(id);
        return ok(name === undefined ? null : ({ id, name } as User));
      }),
    },
    cashRegisterRepository: {
      findById: jest.fn(async () =>
        ok<CashRegister | null>(
          CashRegister.fromPersistence({
            id: CASH_ID,
            registerNumber: 12,
            openedById: USER_ID,
            closedById: null,
            openedAt: NOW,
            closedAt: null,
            initialAmount: 0,
            expectedAmount: null,
            countedAmount: null,
            status: CashRegisterStatusEnum.OPEN,
            createdAt: NOW,
            updatedAt: NOW,
          }),
        ),
      ),
    },
    saleRepository: {
      findPage: jest.fn(async () => ok({ items: [makeSale()], total: 7 })),
      findById: jest.fn(async (id: string) =>
        ok(id === SALE_ID ? makeSale() : null),
      ),
    },
    saleItemRepository: {
      findBySaleId: jest.fn(async () =>
        ok([
          SaleItem.fromPersistence({
            id: ITEM_ID,
            saleId: SALE_ID,
            productId: null,
            planId: PLAN_ID,
            description: 'Mensual',
            quantity: 1,
            unitPrice: 80_000,
            subtotal: 80_000,
            createdAt: NOW,
            updatedAt: NOW,
          }).getValue(),
        ]),
      ),
    },
    paymentRepository: {
      findBySaleId: jest.fn(async () =>
        ok([
          Payment.fromPersistence({
            id: PAYMENT_ID,
            saleId: SALE_ID,
            cashRegisterId: CASH_ID,
            userId: USER_ID,
            amount: 30_000,
            method: PaymentMethodEnum.CASH,
            createdAt: NOW,
            updatedAt: NOW,
          }),
        ]),
      ),
    },
    membershipRepository: {
      expireOverdue: jest.fn(async () => ok(0)),
      findAll: jest.fn(async () =>
        ok([
          // ACTIVE en BD pero vencida hoy: debe salir EXPIRED.
          Membership.fromPersistence({
            id: MEMBERSHIP_ID,
            customerId: CUSTOMER_ID,
            planId: PLAN_ID,
            saleId: SALE_ID,
            startDate: new Date('2026-10-14T00:00:00.000Z'),
            endDate: new Date('2026-11-14T00:00:00.000Z'),
            status: MembershipStatusEnum.ACTIVE,
            createdAt: NOW,
            updatedAt: NOW,
          }),
        ]),
      ),
    },
  };
  const uow = new FakeUnitOfWork(repos as unknown as UnitOfWorkRepositories);
  return {
    repos,
    findAll: new FindAllSalesUseCase(uow),
    findById: new FindByIdSaleUseCase(uow, () => NOW),
  };
}

describe('FindAllSalesUseCase', () => {
  it('pasa filtros y página al repositorio y devuelve { items, page, pageSize, total }', async () => {
    const { findAll, repos } = setup();
    const startDate = new Date('2026-11-01T00:00:00.000Z');
    const endDate = new Date('2026-11-30T23:59:59.999Z');

    const result = await findAll.execute({
      cashRegisterId: CASH_ID,
      customerId: CUSTOMER_ID,
      status: SaleStatusEnum.PENDING,
      paymentType: PaymentTypeEnum.INSTALLMENTS,
      startDate,
      endDate,
      saleNumber: 45,
      page: 2,
      pageSize: 5,
    });

    expect(repos.saleRepository.findPage).toHaveBeenCalledWith(
      {
        cashRegisterId: CASH_ID,
        customerId: CUSTOMER_ID,
        status: SaleStatusEnum.PENDING,
        type: PaymentTypeEnum.INSTALLMENTS,
        startDate,
        endDate,
        saleNumber: 45,
      },
      { page: 2, pageSize: 5 },
    );
    expect(result.getValue().page).toBe(2);
    expect(result.getValue().pageSize).toBe(5);
    expect(result.getValue().total).toBe(7);
    expect(result.getValue().items).toEqual([
      {
        id: SALE_ID,
        saleNumber: 45,
        cashRegisterId: CASH_ID,
        userId: USER_ID,
        customerId: CUSTOMER_ID,
        paymentType: PaymentTypeEnum.INSTALLMENTS,
        status: SaleStatusEnum.PENDING,
        total: 80_000,
        pendingBalance: 50_000,
        createdAt: NOW,
        cancelledAt: null,
        cancelledById: null,
        cancellationReason: null,
      },
    ]);
  });

  it('sin página pedida usa la página 1 de 50', async () => {
    const { findAll, repos } = setup();

    const result = await findAll.execute();

    expect(repos.saleRepository.findPage).toHaveBeenCalledWith(
      expect.any(Object),
      { page: 1, pageSize: 50 },
    );
    expect(result.getValue()).toMatchObject({
      page: 1,
      pageSize: 50,
      total: 7,
    });
  });

  it('rango de fechas invertido -> VALIDATION sin consultar', async () => {
    const { findAll, repos } = setup();

    const result = await findAll.execute({
      startDate: new Date('2026-11-30T00:00:00.000Z'),
      endDate: new Date('2026-11-01T00:00:00.000Z'),
    });

    expect(result.getError().kind).toBe('VALIDATION');
    expect(result.getError().code).toBe(SaleErrorCode.INVALID_DATE_RANGE);
    expect(repos.saleRepository.findPage).not.toHaveBeenCalled();
  });

  it('error inesperado -> 500 SALE_FIND_FAILED', async () => {
    const { findAll, repos } = setup();
    repos.saleRepository.findPage.mockRejectedValueOnce(new TypeError('bug'));

    const result = await findAll.execute();

    expect(result.getError().kind).toBe('INTERNAL');
    expect(result.getError().code).toBe(SaleErrorCode.FIND_FAILED);
  });
});

describe('FindByIdSaleUseCase', () => {
  it('devuelve cabecera, líneas, pagos y membresías (estado efectivo)', async () => {
    const { findById, repos } = setup();

    const result = await findById.execute(SALE_ID);

    const out = result.getValue();
    expect(out.id).toBe(SALE_ID);
    expect(out.saleNumber).toBe(45);
    expect(out.userId).toBe(USER_ID);
    expect(out.userName).toBe('Ana Pérez');
    expect(out.cancelledByName).toBeNull();
    expect(out.cashRegisterNumber).toBe(12);
    expect(out.items).toEqual([
      expect.objectContaining({ planId: PLAN_ID, productId: null }),
    ]);
    expect(out.payments).toEqual([
      expect.objectContaining({ id: PAYMENT_ID, amount: 30_000 }),
    ]);
    expect(out.memberships).toEqual([
      expect.objectContaining({
        id: MEMBERSHIP_ID,
        status: MembershipStatusEnum.EXPIRED,
        endDate: '2026-11-14',
      }),
    ]);
    expect(repos.membershipRepository.findAll).toHaveBeenCalledWith({
      saleId: SALE_ID,
    });
  });

  it('names who cancelled the sale, even if it is not who sold it', async () => {
    const { findById, repos } = setup();
    repos.saleRepository.findById.mockResolvedValueOnce(
      ok(makeSale(CANCELLER_ID)),
    );

    const out = (await findById.execute(SALE_ID)).getValue();

    expect(out.userName).toBe('Ana Pérez');
    expect(out.cancelledByName).toBe('Luis Gómez');
  });

  it('fails instead of answering without the register number when it is missing', async () => {
    const { findById, repos } = setup();
    repos.cashRegisterRepository.findById.mockResolvedValueOnce(ok(null));

    const result = await findById.execute(SALE_ID);

    expect(result.getError().kind).toBe('INTERNAL');
  });

  it('venta inexistente -> NOT_FOUND SALE_NOT_FOUND', async () => {
    const { findById, repos } = setup();

    const result = await findById.execute(
      '99999999-9999-4999-8999-000000000000',
    );

    expect(result.getError().kind).toBe('NOT_FOUND');
    expect(result.getError().code).toBe(SaleErrorCode.NOT_FOUND);
    expect(repos.saleItemRepository.findBySaleId).not.toHaveBeenCalled();
  });
});
