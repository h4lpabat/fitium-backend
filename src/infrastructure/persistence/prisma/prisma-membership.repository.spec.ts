import { MembershipStatusEnum } from 'src/domain/enums/membership-status.enum';
import { Prisma } from 'src/generated/prisma/client';
import { PrismaService } from 'src/prisma/prisma.service';
import { PrismaMembershipRepository } from './prisma-membership.repository';

const CUSTOMER_ID = '66666666-6666-4666-8666-666666666666';
const SALE_ID = '77777777-7777-4777-8777-777777777777';
const TODAY = new Date('2026-11-14T00:00:00.000Z');

function setup() {
  const client = {
    $executeRaw: jest.fn(async () => 2),
    $queryRaw: jest.fn(async () => [{ id: CUSTOMER_ID }]),
    membership: {
      findMany: jest.fn(async () => []),
      count: jest.fn(async () => 0),
      findFirst: jest.fn(
        async (): Promise<{ id: string; saleId: string } | null> => null,
      ),
      updateMany: jest.fn(async () => ({ count: 0 })),
      aggregate: jest.fn(async () => ({
        _max: { endDate: new Date('2026-12-01T00:00:00.000Z') },
      })),
    },
  };
  const repository = new PrismaMembershipRepository(
    client as unknown as PrismaService,
  );
  return { client, repository };
}

/** Reconstruye el SQL de una llamada con plantilla etiquetada. */
function sqlOf(call: unknown[]): { text: string; values: unknown[] } {
  const [strings, ...values] = call as [TemplateStringsArray, ...unknown[]];
  const text = strings.join('?').replace(/\s+/g, ' ');
  return { text, values };
}

describe('PrismaMembershipRepository', () => {
  it('expireOverdue: un solo UPDATE con SKIP LOCKED y la fecha como YYYY-MM-DD', async () => {
    const { client, repository } = setup();

    const result = await repository.expireOverdue(TODAY);

    expect(result.getValue()).toBe(2);
    expect(client.$executeRaw).toHaveBeenCalledTimes(1);
    const { text, values } = sqlOf(client.$executeRaw.mock.calls[0]);
    expect(text).toContain('UPDATE "memberships"');
    expect(text).toContain(`"status" = 'EXPIRED'`);
    expect(text).toContain(`"status" = 'ACTIVE'`);
    expect(text).toContain('"end_date" <= ?::date');
    expect(text).toContain('FOR UPDATE SKIP LOCKED');
    expect(values[1]).toBe('2026-11-14');
  });

  it('expireOverdue fija updated_at con el instante actual como parámetro (UTC, como Prisma), no con NOW()', async () => {
    jest.useFakeTimers({ now: new Date('2026-11-15T02:30:00.000Z') });
    try {
      const { client, repository } = setup();

      await repository.expireOverdue(TODAY);

      const { text, values } = sqlOf(client.$executeRaw.mock.calls[0]);
      expect(text).not.toContain('NOW()');
      expect(text).toContain('"updated_at" = ?::timestamp');
      expect(values[0]).toEqual(new Date('2026-11-15T02:30:00.000Z'));
    } finally {
      jest.useRealTimers();
    }
  });

  it('expireOverdue por cliente añade el filtro parametrizado', async () => {
    const { client, repository } = setup();

    await repository.expireOverdue(TODAY, CUSTOMER_ID.toUpperCase());

    const { values } = sqlOf(client.$executeRaw.mock.calls[0]);
    const filter = values[2] as Prisma.Sql;
    expect(filter.sql).toContain('"customer_id" = ');
    expect(filter.values).toEqual([CUSTOMER_ID]);
  });

  it('expireOverdue valida id y fecha antes de consultar', async () => {
    const { client, repository } = setup();

    expect(
      (await repository.expireOverdue(TODAY, 'no-uuid')).getError().code,
    ).toBe('VALIDATION');
    expect(
      (await repository.expireOverdue(new Date('x'))).getError().code,
    ).toBe('VALIDATION');
    expect(client.$executeRaw).not.toHaveBeenCalled();
  });

  it('lockCustomer usa FOR NO KEY UPDATE y devuelve si existe', async () => {
    const { client, repository } = setup();

    expect((await repository.lockCustomer(CUSTOMER_ID)).getValue()).toBe(true);
    const { text, values } = sqlOf(client.$queryRaw.mock.calls[0]);
    expect(text).toContain('FROM "customers"');
    expect(text).toContain('FOR NO KEY UPDATE');
    expect(values).toEqual([CUSTOMER_ID]);

    client.$queryRaw.mockResolvedValueOnce([]);
    expect((await repository.lockCustomer(CUSTOMER_ID)).getValue()).toBe(false);
  });

  it('findLatestActiveEndDate: max endDate ACTIVE con endDate > hoy', async () => {
    const { client, repository } = setup();

    const result = await repository.findLatestActiveEndDate(CUSTOMER_ID, TODAY);

    expect(result.getValue()).toEqual(new Date('2026-12-01T00:00:00.000Z'));
    expect(client.membership.aggregate).toHaveBeenCalledWith({
      _max: { endDate: true },
      where: {
        customerId: CUSTOMER_ID,
        status: 'ACTIVE',
        endDate: { gt: TODAY },
      },
    });
  });

  it('findAll traduce el estado efectivo a condiciones de BD', async () => {
    const { client, repository } = setup();

    await repository.findAll({
      status: MembershipStatusEnum.ACTIVE,
      today: TODAY,
    });
    await repository.findAll({
      status: MembershipStatusEnum.EXPIRED,
      today: TODAY,
    });
    await repository.findAll({ status: MembershipStatusEnum.CANCELLED });

    const wheres = client.membership.findMany.mock.calls.map(
      (call: unknown[]) => (call[0] as { where: unknown }).where,
    );
    expect(wheres).toEqual([
      { status: 'ACTIVE', endDate: { gt: TODAY } },
      {
        OR: [
          { status: 'EXPIRED' },
          { status: 'ACTIVE', endDate: { lte: TODAY } },
        ],
      },
      { status: 'CANCELLED' },
    ]);
  });

  it('findPage: count + findMany con el mismo where (estado efectivo), orden estable y skip/take', async () => {
    const { client, repository } = setup();
    client.membership.count.mockResolvedValueOnce(73);

    const result = await repository.findPage(
      {
        customerId: CUSTOMER_ID.toUpperCase(),
        status: MembershipStatusEnum.ACTIVE,
        today: TODAY,
      },
      { page: 2, pageSize: 50 },
    );

    const where = {
      customerId: CUSTOMER_ID,
      status: 'ACTIVE',
      endDate: { gt: TODAY },
    };
    expect(client.membership.count).toHaveBeenCalledWith({ where });
    expect(client.membership.findMany).toHaveBeenCalledWith({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: 50,
      take: 50,
    });
    expect(result.getValue()).toEqual({ items: [], total: 73 });
  });

  it('findPage activeOn: startDate <= day < endDate (exclusive end), no CANCELLED membership or sale, ANDed with the other filters', async () => {
    const { client, repository } = setup();
    const activeOn = new Date('2026-10-20T00:00:00.000Z');

    await repository.findPage(
      {
        customerId: CUSTOMER_ID,
        status: MembershipStatusEnum.EXPIRED,
        today: TODAY,
        activeOn,
      },
      { page: 1, pageSize: 50 },
    );
    await repository.findPage({ activeOn }, { page: 1, pageSize: 50 });

    const activeOnWhere = {
      startDate: { lte: activeOn },
      endDate: { gt: activeOn },
      status: { not: 'CANCELLED' },
      sale: { status: { not: 'CANCELLED' } },
    };
    const wheres = client.membership.findMany.mock.calls.map(
      (call: unknown[]) => (call[0] as { where: unknown }).where,
    );
    expect(wheres).toEqual([
      {
        customerId: CUSTOMER_ID,
        OR: [
          { status: 'EXPIRED' },
          { status: 'ACTIVE', endDate: { lte: TODAY } },
        ],
        AND: [activeOnWhere],
      },
      { AND: [activeOnWhere] },
    ]);
    expect(
      client.membership.count.mock.calls.map(
        (call: unknown[]) => (call[0] as { where: unknown }).where,
      ),
    ).toEqual(wheres);
  });

  it('findPage activeOn with status ACTIVE keeps both endDate conditions', async () => {
    const { client, repository } = setup();
    const activeOn = new Date('2026-12-01T00:00:00.000Z');

    await repository.findPage(
      { status: MembershipStatusEnum.ACTIVE, today: TODAY, activeOn },
      { page: 1, pageSize: 50 },
    );

    expect(client.membership.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: 'ACTIVE',
          endDate: { gt: TODAY },
          AND: [
            {
              startDate: { lte: activeOn },
              endDate: { gt: activeOn },
              status: { not: 'CANCELLED' },
              sale: { status: { not: 'CANCELLED' } },
            },
          ],
        },
      }),
    );
  });

  it('findPage activeOn: normalizes to the calendar day (00:00Z)', async () => {
    const { client, repository } = setup();

    await repository.findPage(
      { activeOn: new Date('2026-10-20T15:30:00.000Z') },
      { page: 1, pageSize: 50 },
    );

    const day = new Date('2026-10-20T00:00:00.000Z');
    expect(client.membership.count).toHaveBeenCalledWith({
      where: {
        AND: [
          {
            startDate: { lte: day },
            endDate: { gt: day },
            status: { not: 'CANCELLED' },
            sale: { status: { not: 'CANCELLED' } },
          },
        ],
      },
    });
  });

  it('findPage activeOn invalid -> VALIDATION on field activeOn without querying', async () => {
    const { client, repository } = setup();

    const result = await repository.findPage(
      { activeOn: new Date('not a date') },
      { page: 1, pageSize: 50 },
    );

    expect(result.getError().code).toBe('VALIDATION');
    expect(result.getError().meta).toMatchObject({ field: 'activeOn' });
    expect(client.membership.count).not.toHaveBeenCalled();
    expect(client.membership.findMany).not.toHaveBeenCalled();
  });

  it('findPage endDateFrom: endDate >= calendar day, no CANCELLED membership or sale, ANDed with activeOn', async () => {
    const { client, repository } = setup();
    const day = new Date('2026-10-20T00:00:00.000Z');

    await repository.findPage(
      { endDateFrom: new Date('2026-10-20T15:30:00.000Z') },
      { page: 1, pageSize: 50 },
    );
    await repository.findPage(
      { activeOn: day, endDateFrom: day },
      { page: 1, pageSize: 50 },
    );

    const notCancelled = {
      status: { not: 'CANCELLED' },
      sale: { status: { not: 'CANCELLED' } },
    };
    const endDateFromWhere = { endDate: { gte: day }, ...notCancelled };
    const wheres = client.membership.findMany.mock.calls.map(
      (call: unknown[]) => (call[0] as { where: unknown }).where,
    );
    expect(wheres).toEqual([
      { AND: [endDateFromWhere] },
      {
        AND: [
          { startDate: { lte: day }, endDate: { gt: day }, ...notCancelled },
          endDateFromWhere,
        ],
      },
    ]);
  });

  it('findPage endDateFrom invalid -> VALIDATION on field endDateFrom without querying', async () => {
    const { client, repository } = setup();

    const result = await repository.findPage(
      { endDateFrom: new Date('not a date') },
      { page: 1, pageSize: 50 },
    );

    expect(result.getError().code).toBe('VALIDATION');
    expect(result.getError().meta).toMatchObject({ field: 'endDateFrom' });
    expect(client.membership.count).not.toHaveBeenCalled();
    expect(client.membership.findMany).not.toHaveBeenCalled();
  });

  it('findPage: página o tamaño inválidos -> VALIDATION sin consultar', async () => {
    const { client, repository } = setup();

    for (const page of [
      { page: 0, pageSize: 10 },
      { page: 1, pageSize: 0 },
      { page: 1, pageSize: 101 },
      { page: 2.5, pageSize: 10 },
    ]) {
      expect((await repository.findPage({}, page)).getError().code).toBe(
        'VALIDATION',
      );
    }
    expect(client.membership.count).not.toHaveBeenCalled();
    expect(client.membership.findMany).not.toHaveBeenCalled();
  });

  it('cancelActiveBySaleId: un solo updateMany solo sobre ACTIVE vigentes de la venta', async () => {
    const { client, repository } = setup();
    client.membership.updateMany.mockResolvedValueOnce({ count: 1 });

    const result = await repository.cancelActiveBySaleId(
      SALE_ID.toUpperCase(),
      TODAY,
    );

    expect(result.getValue()).toBe(1);
    expect(client.membership.updateMany).toHaveBeenCalledTimes(1);
    expect(client.membership.updateMany).toHaveBeenCalledWith({
      where: {
        saleId: SALE_ID,
        status: 'ACTIVE',
        endDate: { gt: TODAY },
      },
      data: { status: 'CANCELLED' },
    });
  });

  it('findLaterChained: primera ACTIVE del cliente de otra venta no anulada con inicio >= fromDate', async () => {
    const { client, repository } = setup();
    const FROM = new Date('2026-12-01T00:00:00.000Z');
    client.membership.findFirst.mockResolvedValueOnce({
      id: '99999999-9999-4999-8999-999999999994',
      saleId: '78888888-7777-4777-8777-777777777777',
    });

    const result = await repository.findLaterChained({
      customerId: CUSTOMER_ID.toUpperCase(),
      fromDate: FROM,
      excludeSaleId: SALE_ID.toUpperCase(),
    });

    expect(result.getValue()).toEqual({
      membershipId: '99999999-9999-4999-8999-999999999994',
      saleId: '78888888-7777-4777-8777-777777777777',
    });
    expect(client.membership.findFirst).toHaveBeenCalledWith({
      where: {
        customerId: CUSTOMER_ID,
        status: 'ACTIVE',
        saleId: { not: SALE_ID },
        startDate: { gte: FROM },
        sale: { status: { not: 'CANCELLED' } },
      },
      orderBy: [{ startDate: 'asc' }, { id: 'asc' }],
      select: { id: true, saleId: true },
    });

    client.membership.findFirst.mockResolvedValueOnce(null);
    expect(
      (
        await repository.findLaterChained({
          customerId: CUSTOMER_ID,
          fromDate: FROM,
          excludeSaleId: SALE_ID,
        })
      ).getValue(),
    ).toBeNull();
  });

  it('findLaterChained valida ids y fecha antes de consultar', async () => {
    const { client, repository } = setup();
    const FROM = new Date('2026-12-01T00:00:00.000Z');

    for (const params of [
      { customerId: 'x', fromDate: FROM, excludeSaleId: SALE_ID },
      { customerId: CUSTOMER_ID, fromDate: FROM, excludeSaleId: 'x' },
      { customerId: CUSTOMER_ID, fromDate: new Date('x'), excludeSaleId: SALE_ID },
    ]) {
      expect(
        (await repository.findLaterChained(params)).getError().code,
      ).toBe('VALIDATION');
    }
    expect(client.membership.findFirst).not.toHaveBeenCalled();
  });

  it('cancelActiveBySaleId valida id y fecha antes de escribir', async () => {
    const { client, repository } = setup();

    expect(
      (await repository.cancelActiveBySaleId('no-uuid', TODAY)).getError().code,
    ).toBe('VALIDATION');
    expect(
      (await repository.cancelActiveBySaleId(SALE_ID, new Date('x'))).getError()
        .code,
    ).toBe('VALIDATION');
    expect(client.membership.updateMany).not.toHaveBeenCalled();
  });
});
