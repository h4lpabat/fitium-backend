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
    expect(values[0]).toBe('2026-11-14');
  });

  it('expireOverdue por cliente añade el filtro parametrizado', async () => {
    const { client, repository } = setup();

    await repository.expireOverdue(TODAY, CUSTOMER_ID.toUpperCase());

    const { values } = sqlOf(client.$executeRaw.mock.calls[0]);
    const filter = values[1] as Prisma.Sql;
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
