import { Customer } from 'src/domain/entities/customer.entity';
import { MembershipPlan } from 'src/domain/entities/membership-plan.entity';
import { Membership } from 'src/domain/entities/membership.entity';
import {
  PaymentTypeEnum,
  Sale,
  SaleStatusEnum,
} from 'src/domain/entities/sale.entity';
import { MembershipStatusEnum } from 'src/domain/enums/membership-status.enum';
import { CustomerRepository } from 'src/domain/repositories/customer.repository';
import { MembershipPlanRepository } from 'src/domain/repositories/membership-plan.repository';
import { MembershipRepository } from 'src/domain/repositories/membership.repository';
import { SaleRepository } from 'src/domain/repositories/sale.repository';
import { Result } from 'src/shared/result';
import { GetCustomerHistoryUseCase } from './get-customer-history.use-case';

const CUSTOMER_ID = '11111111-1111-4111-8111-111111111111';
const CASH_REGISTER_ID = '22222222-2222-4222-8222-222222222222';
const USER_ID = '33333333-3333-4333-8333-333333333333';
const PLAN_ID = '44444444-4444-4444-8444-444444444444';

function buildCustomer(isActive = true): Customer {
  return Customer.fromPersistence({
    id: CUSTOMER_ID,
    firstName: 'Ana',
    lastName: 'Gómez',
    phone: '3001234567',
    email: 'ana@example.com',
    isActive,
    createdAt: new Date('2025-01-01T00:00:00.000Z'),
    updatedAt: new Date('2025-01-01T00:00:00.000Z'),
  });
}

function buildSale(props: {
  id: string;
  createdAt: string;
  status: SaleStatusEnum;
  pendingBalance: number;
  total?: number;
}): Sale {
  return Sale.fromPersistence({
    id: props.id,
    saleNumber: 45,
    cashRegisterId: CASH_REGISTER_ID,
    userId: USER_ID,
    customerId: CUSTOMER_ID,
    paymentType: PaymentTypeEnum.INSTALLMENTS,
    total: props.total ?? 100_000,
    pendingBalance: props.pendingBalance,
    status: props.status,
    createdAt: new Date(props.createdAt),
    updatedAt: new Date(props.createdAt),
    cancelledAt:
      props.status === SaleStatusEnum.CANCELLED
        ? new Date('2026-02-15T00:00:00.000Z')
        : null,
    cancelledById: props.status === SaleStatusEnum.CANCELLED ? USER_ID : null,
    cancellationReason:
      props.status === SaleStatusEnum.CANCELLED ? 'Cliente desistió' : null,
  });
}

function buildMembership(props: {
  id: string;
  startDate: string;
  endDate: string;
  status: MembershipStatusEnum;
}): Membership {
  return Membership.fromPersistence({
    id: props.id,
    customerId: CUSTOMER_ID,
    planId: PLAN_ID,
    saleId: '55555555-5555-4555-8555-555555555555',
    startDate: new Date(props.startDate),
    endDate: new Date(props.endDate),
    status: props.status,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  });
}

function buildPlan(): MembershipPlan {
  return MembershipPlan.fromPersistence({
    id: PLAN_ID,
    name: 'Mensual',
    durationDays: null,
    durationMonths: 1,
    price: 80_000,
    isActive: true,
    createdAt: new Date('2025-01-01T00:00:00.000Z'),
    updatedAt: new Date('2025-01-01T00:00:00.000Z'),
  });
}

function buildRepositories() {
  const customerRepository = {
    findById: jest.fn(),
  } as unknown as jest.Mocked<CustomerRepository>;

  const saleRepository = {
    findAll: jest.fn(),
  } as unknown as jest.Mocked<SaleRepository>;

  const membershipRepository = {
    findAll: jest.fn(),
  } as unknown as jest.Mocked<MembershipRepository>;

  const membershipPlanRepository = {
    findById: jest.fn(),
  } as unknown as jest.Mocked<MembershipPlanRepository>;

  return {
    customerRepository,
    saleRepository,
    membershipRepository,
    membershipPlanRepository,
  };
}

describe('GetCustomerHistoryUseCase', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-06-15T12:00:00.000Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.clearAllMocks();
  });

  it('returns the history with pending balance and current membership', async () => {
    const repositories = buildRepositories();

    const newerSale = buildSale({
      id: '66666666-6666-4666-8666-666666666666',
      createdAt: '2026-06-10T00:00:00.000Z',
      status: SaleStatusEnum.PENDING,
      pendingBalance: 40_000,
    });
    const olderSale = buildSale({
      id: '77777777-7777-4777-8777-777777777777',
      createdAt: '2026-05-10T00:00:00.000Z',
      status: SaleStatusEnum.PAID,
      pendingBalance: 0,
      total: 60_000,
    });
    const cancelledSale = buildSale({
      id: '88888888-8888-4888-8888-888888888888',
      createdAt: '2026-06-12T00:00:00.000Z',
      status: SaleStatusEnum.CANCELLED,
      pendingBalance: 90_000,
    });
    const currentMembership = buildMembership({
      id: '99999999-9999-4999-8999-999999999999',
      startDate: '2026-06-01T00:00:00.000Z',
      endDate: '2026-07-01T00:00:00.000Z',
      status: MembershipStatusEnum.ACTIVE,
    });
    const expiredMembership = buildMembership({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      startDate: '2026-04-01T00:00:00.000Z',
      endDate: '2026-05-01T00:00:00.000Z',
      status: MembershipStatusEnum.EXPIRED,
    });

    repositories.customerRepository.findById.mockResolvedValue(
      Result.ok(buildCustomer()),
    );
    repositories.saleRepository.findAll.mockResolvedValue(
      Result.ok([olderSale, newerSale, cancelledSale]),
    );
    repositories.membershipRepository.findAll.mockResolvedValue(
      Result.ok([expiredMembership, currentMembership]),
    );
    repositories.membershipPlanRepository.findById.mockResolvedValue(
      Result.ok(buildPlan()),
    );

    const useCase = new GetCustomerHistoryUseCase(
      repositories.customerRepository,
      repositories.saleRepository,
      repositories.membershipRepository,
      repositories.membershipPlanRepository,
    );

    const result = await useCase.execute(CUSTOMER_ID);

    expect(result.isSuccess()).toBe(true);

    const history = result.getValue();

    expect(history.customer).toEqual({
      id: CUSTOMER_ID,
      firstName: 'Ana',
      lastName: 'Gómez',
      email: 'ana@example.com',
      phone: '3001234567',
      status: true,
    });
    expect(history.pendingBalance).toBe(40_000);
    expect(history.sales[0].saleNumber).toBe(45);
    expect(history.currentMembership).toMatchObject({
      id: currentMembership.id,
      planName: 'Mensual',
      status: MembershipStatusEnum.ACTIVE,
    });
    expect(history.sales.map((sale) => sale.id)).toEqual([
      cancelledSale.id,
      newerSale.id,
      olderSale.id,
    ]);
    expect(repositories.saleRepository.findAll).toHaveBeenCalledWith({
      customerId: CUSTOMER_ID,
    });
    expect(repositories.membershipRepository.findAll).toHaveBeenCalledWith({
      customerId: CUSTOMER_ID,
    });
  });

  it('returns a null current membership when none is active', async () => {
    const repositories = buildRepositories();

    repositories.customerRepository.findById.mockResolvedValue(
      Result.ok(buildCustomer()),
    );
    repositories.saleRepository.findAll.mockResolvedValue(Result.ok([]));
    repositories.membershipRepository.findAll.mockResolvedValue(
      Result.ok([
        buildMembership({
          id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          startDate: '2026-04-01T00:00:00.000Z',
          endDate: '2026-05-01T00:00:00.000Z',
          status: MembershipStatusEnum.EXPIRED,
        }),
      ]),
    );

    const useCase = new GetCustomerHistoryUseCase(
      repositories.customerRepository,
      repositories.saleRepository,
      repositories.membershipRepository,
      repositories.membershipPlanRepository,
    );

    const result = await useCase.execute(CUSTOMER_ID);

    expect(result.isSuccess()).toBe(true);
    expect(result.getValue().currentMembership).toBeNull();
    expect(
      repositories.membershipPlanRepository.findById,
    ).not.toHaveBeenCalled();
  });

  it('fails with NOT_FOUND when the customer does not exist', async () => {
    const repositories = buildRepositories();

    repositories.customerRepository.findById.mockResolvedValue(Result.ok(null));

    const useCase = new GetCustomerHistoryUseCase(
      repositories.customerRepository,
      repositories.saleRepository,
      repositories.membershipRepository,
      repositories.membershipPlanRepository,
    );

    const result = await useCase.execute(CUSTOMER_ID);

    expect(result.isFailure()).toBe(true);
    expect(result.getError().kind).toBe('NOT_FOUND');
    expect(repositories.saleRepository.findAll).not.toHaveBeenCalled();
  });

  describe('current membership uses the America/Bogota calendar day', () => {
    // 2026-12-07T01:00Z is 2026-12-06 20:00 in Bogota (UTC-5).
    const EVENING_IN_BOGOTA = new Date('2026-12-07T01:00:00.000Z');

    async function findCurrentMembership(membership: Membership) {
      jest.setSystemTime(EVENING_IN_BOGOTA);
      const repositories = buildRepositories();
      repositories.customerRepository.findById.mockResolvedValue(
        Result.ok(buildCustomer()),
      );
      repositories.saleRepository.findAll.mockResolvedValue(Result.ok([]));
      repositories.membershipRepository.findAll.mockResolvedValue(
        Result.ok([membership]),
      );
      repositories.membershipPlanRepository.findById.mockResolvedValue(
        Result.ok(buildPlan()),
      );

      const useCase = new GetCustomerHistoryUseCase(
        repositories.customerRepository,
        repositories.saleRepository,
        repositories.membershipRepository,
        repositories.membershipPlanRepository,
      );

      const result = await useCase.execute(CUSTOMER_ID);
      expect(result.isSuccess()).toBe(true);
      return result.getValue().currentMembership;
    }

    it('keeps a membership whose last day is today in Bogota as current after 19:00', async () => {
      const membership = buildMembership({
        id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        startDate: '2026-11-06T00:00:00.000Z',
        endDate: '2026-12-07T00:00:00.000Z',
        status: MembershipStatusEnum.ACTIVE,
      });

      const currentMembership = await findCurrentMembership(membership);

      expect(currentMembership?.id).toBe(membership.id);
    });

    it('does not treat a membership starting tomorrow in Bogota as current after 19:00', async () => {
      const membership = buildMembership({
        id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        startDate: '2026-12-07T00:00:00.000Z',
        endDate: '2027-01-07T00:00:00.000Z',
        status: MembershipStatusEnum.ACTIVE,
      });

      const currentMembership = await findCurrentMembership(membership);

      expect(currentMembership).toBeNull();
    });
  });
});
