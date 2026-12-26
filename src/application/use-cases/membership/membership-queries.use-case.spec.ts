import { MembershipErrorCode } from 'src/application/errors/membership-error-codes';
import {
  UnitOfWork,
  UnitOfWorkRepositories,
} from 'src/application/shared/unit-of-work';
import { Membership } from 'src/domain/entities/membership.entity';
import { MembershipStatusEnum } from 'src/domain/enums/membership-status.enum';
import { RepositoryError } from 'src/domain/errors/repository.error';
import { Result } from 'src/shared/result';
import { FindAllMembershipsUseCase } from './find-all-memberships.use-case';
import { FindByIdMembershipUseCase } from './find-by-id-membership.use-case';
import { FindMembershipsByCustomerUseCase } from './find-memberships-by-customer.use-case';

const CUSTOMER_ID = '66666666-6666-4666-8666-666666666666';
const PLAN_ID = '44444444-4444-4444-8444-444444444441';
const SALE_ID = '77777777-7777-4777-8777-777777777777';
const M_CURRENT = '99999999-9999-4999-8999-000000000001';
const M_OVERDUE = '99999999-9999-4999-8999-000000000002';
const M_FUTURE = '99999999-9999-4999-8999-000000000003';
/** 2026-11-15T02:00Z = 2026-11-14 21:00 en Bogotá. */
const NOW = new Date('2026-11-15T02:00:00.000Z');
const TODAY = new Date('2026-11-14T00:00:00.000Z');
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

const ok = <T>(value: T) => Result.ok<T, RepositoryError>(value);

function membership(id: string, start: string, end: string): Membership {
  return Membership.fromPersistence({
    id,
    customerId: CUSTOMER_ID,
    planId: PLAN_ID,
    saleId: SALE_ID,
    startDate: day(start),
    endDate: day(end),
    status: MembershipStatusEnum.ACTIVE,
    createdAt: NOW,
    updatedAt: NOW,
  });
}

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
  const calls: string[] = [];
  const repos = {
    customerRepository: {
      findById: jest.fn(async (id: string) =>
        ok(id === CUSTOMER_ID ? ({ id, isActive: true } as never) : null),
      ),
    },
    membershipRepository: {
      expireOverdue: jest.fn(async () => {
        calls.push('expire');
        return ok(1);
      }),
      findPage: jest.fn(async () => {
        calls.push('findPage');
        return ok({
          items: [
            membership(M_FUTURE, '2026-12-14', '2027-01-14'),
            membership(M_CURRENT, '2026-11-14', '2026-12-14'),
            // Quedó ACTIVE en BD (p. ej. fila saltada por SKIP LOCKED).
            membership(M_OVERDUE, '2026-10-14', '2026-11-14'),
          ],
          total: 12,
        });
      }),
      findById: jest.fn(async (id: string) => {
        calls.push('findById');
        return ok(
          id === M_OVERDUE
            ? membership(M_OVERDUE, '2026-10-14', '2026-11-14')
            : null,
        );
      }),
    },
  };
  const uow = new FakeUnitOfWork(repos as unknown as UnitOfWorkRepositories);
  const clock = () => NOW;
  return {
    repos,
    calls,
    findAll: new FindAllMembershipsUseCase(uow, clock),
    byCustomer: new FindMembershipsByCustomerUseCase(uow, clock),
    byId: new FindByIdMembershipUseCase(uow, clock),
  };
}

describe('Consultas de membresías', () => {
  it('findAll: expira primero (hoy Bogotá) y pasa filtros + today + página', async () => {
    const { findAll, repos, calls } = setup();

    const result = await findAll.execute({
      customerId: CUSTOMER_ID,
      status: MembershipStatusEnum.ACTIVE,
      page: 3,
      pageSize: 10,
    });

    expect(result.isSuccess()).toBe(true);
    expect(calls).toEqual(['expire', 'findPage']);
    expect(repos.membershipRepository.expireOverdue).toHaveBeenCalledWith(
      TODAY,
    );
    expect(repos.membershipRepository.findPage).toHaveBeenCalledWith(
      {
        customerId: CUSTOMER_ID,
        status: MembershipStatusEnum.ACTIVE,
        today: TODAY,
      },
      { page: 3, pageSize: 10 },
    );
    expect(result.getValue()).toMatchObject({
      page: 3,
      pageSize: 10,
      total: 12,
    });
  });

  it('findAll forwards activeOn to the repository filters, still expiring with today first', async () => {
    const { findAll, repos, calls } = setup();
    const activeOn = day('2026-10-20');

    const result = await findAll.execute({
      activeOn,
      status: MembershipStatusEnum.EXPIRED,
    });

    expect(result.isSuccess()).toBe(true);
    expect(calls).toEqual(['expire', 'findPage']);
    expect(repos.membershipRepository.expireOverdue).toHaveBeenCalledWith(
      TODAY,
    );
    expect(repos.membershipRepository.findPage.mock.calls[0]).toEqual([
      {
        customerId: undefined,
        status: MembershipStatusEnum.EXPIRED,
        activeOn,
        today: TODAY,
      },
      { page: 1, pageSize: 50 },
    ]);
  });

  it('findAll forwards endDateFrom to the repository filters', async () => {
    const { findAll, repos } = setup();
    const endDateFrom = day('2026-10-01');

    const result = await findAll.execute({ endDateFrom });

    expect(result.isSuccess()).toBe(true);
    expect(repos.membershipRepository.findPage).toHaveBeenCalledWith(
      { endDateFrom, today: TODAY },
      { page: 1, pageSize: 50 },
    );
  });

  it('findAll sin página pedida usa la página 1 de 50', async () => {
    const { findAll, repos } = setup();

    const result = await findAll.execute();

    expect(repos.membershipRepository.findPage).toHaveBeenCalledWith(
      expect.any(Object),
      { page: 1, pageSize: 50 },
    );
    expect(result.getValue()).toMatchObject({ page: 1, pageSize: 50 });
  });

  it('mapea estado efectivo, fechas YYYY-MM-DD e isCurrent', async () => {
    const { findAll } = setup();

    const out = (await findAll.execute()).getValue().items;

    expect(out.map((m) => [m.id, m.status, m.isCurrent])).toEqual([
      [M_FUTURE, MembershipStatusEnum.ACTIVE, false],
      [M_CURRENT, MembershipStatusEnum.ACTIVE, true],
      [M_OVERDUE, MembershipStatusEnum.EXPIRED, false],
    ]);
    expect(out[1]).toMatchObject({
      startDate: '2026-11-14',
      endDate: '2026-12-14',
      saleId: SALE_ID,
    });
  });

  it('por cliente: 404 si el cliente no existe, sin expirar', async () => {
    const { byCustomer, repos } = setup();

    const result = await byCustomer.execute(
      '66666666-6666-4666-8666-000000000000',
    );

    expect(result.getError().kind).toBe('NOT_FOUND');
    expect(result.getError().code).toBe(MembershipErrorCode.CUSTOMER_NOT_FOUND);
    expect(repos.membershipRepository.expireOverdue).not.toHaveBeenCalled();
  });

  it('por cliente: expira solo las del cliente y lista su historial paginado', async () => {
    const { byCustomer, repos } = setup();

    const result = await byCustomer.execute(CUSTOMER_ID, {
      page: 2,
      pageSize: 3,
    });

    expect(result.getValue().items).toHaveLength(3);
    expect(result.getValue()).toMatchObject({
      page: 2,
      pageSize: 3,
      total: 12,
    });
    expect(repos.membershipRepository.expireOverdue).toHaveBeenCalledWith(
      TODAY,
      CUSTOMER_ID,
    );
    expect(repos.membershipRepository.findPage).toHaveBeenCalledWith(
      { customerId: CUSTOMER_ID },
      { page: 2, pageSize: 3 },
    );
  });

  it('por cliente sin página pedida usa la página 1 de 50', async () => {
    const { byCustomer, repos } = setup();

    await byCustomer.execute(CUSTOMER_ID);

    expect(repos.membershipRepository.findPage).toHaveBeenCalledWith(
      { customerId: CUSTOMER_ID },
      { page: 1, pageSize: 50 },
    );
  });

  it('por id: devuelve la membresía con estado efectivo SIN el UPDATE global de expiración; 404 si no existe', async () => {
    const { byId, calls, repos } = setup();

    const found = await byId.execute(M_OVERDUE);
    // Quedó ACTIVE en BD y vencida: el mapper la devuelve como EXPIRED.
    expect(found.getValue().status).toBe(MembershipStatusEnum.EXPIRED);
    expect(calls).toEqual(['findById']);
    expect(repos.membershipRepository.expireOverdue).not.toHaveBeenCalled();

    const missing = await byId.execute(M_CURRENT);
    expect(missing.getError().kind).toBe('NOT_FOUND');
    expect(missing.getError().code).toBe(MembershipErrorCode.NOT_FOUND);
  });

  it('error de repositorio se traduce; un bug sale como 500 FIND_FAILED', async () => {
    const { findAll, repos } = setup();
    repos.membershipRepository.expireOverdue.mockResolvedValueOnce(
      Result.fail(RepositoryError.unavailable()),
    );
    expect((await findAll.execute()).getError().kind).toBe('INFRASTRUCTURE');

    repos.membershipRepository.findPage.mockRejectedValueOnce(
      new TypeError('bug'),
    );
    const bug = await findAll.execute();
    expect(bug.getError().kind).toBe('INTERNAL');
    expect(bug.getError().code).toBe(MembershipErrorCode.FIND_FAILED);
  });
});
