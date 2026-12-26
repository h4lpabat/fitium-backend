import {
  FindAllMembershipsSchema,
  FindMembershipsByCustomerQuerySchema,
} from './find-all-memberships.request';

const CUSTOMER_ID = '66666666-6666-4666-8666-666666666666';

describe('FindAllMembershipsSchema', () => {
  it('acepta customerId y status opcionales; página 1 de 50 por defecto', () => {
    expect(FindAllMembershipsSchema.parse({})).toEqual({
      page: 1,
      pageSize: 50,
    });
    expect(
      FindAllMembershipsSchema.parse({
        customerId: CUSTOMER_ID,
        status: 'EXPIRED',
        page: '2',
        pageSize: '20',
      }),
    ).toEqual({
      customerId: CUSTOMER_ID,
      status: 'EXPIRED',
      page: 2,
      pageSize: 20,
    });
  });

  it('rechaza customerId no UUID y estado desconocido', () => {
    expect(
      FindAllMembershipsSchema.safeParse({ customerId: 'x' }).success,
    ).toBe(false);
    expect(
      FindAllMembershipsSchema.safeParse({ status: 'PAUSED' }).success,
    ).toBe(false);
  });

  it('parámetros desconocidos -> inválido (400)', () => {
    for (const query of [{ state: 'ACTIVE' }, { saleId: CUSTOMER_ID }]) {
      expect(FindAllMembershipsSchema.safeParse(query).success).toBe(false);
    }
  });

  it('activeOn: YYYY-MM-DD becomes the calendar day at 00:00Z (DB DATE convention)', () => {
    expect(
      FindAllMembershipsSchema.parse({
        activeOn: '2026-11-14',
        status: 'ACTIVE',
        page: '2',
      }),
    ).toEqual({
      activeOn: new Date('2026-11-14T00:00:00.000Z'),
      status: 'ACTIVE',
      page: 2,
      pageSize: 50,
    });
    expect(
      FindAllMembershipsSchema.parse({ activeOn: ' 2024-02-29 ' }).activeOn,
    ).toEqual(new Date('2024-02-29T00:00:00.000Z'));
  });

  it('activeOn: rejects anything that is not an existing YYYY-MM-DD day', () => {
    for (const activeOn of [
      '',
      '2026-02-30',
      '2026-13-01',
      '2026-1-5',
      '14/11/2026',
      '2026-11-14T00:00:00Z',
      'today',
    ]) {
      const parsed = FindAllMembershipsSchema.safeParse({ activeOn });
      expect(parsed.success).toBe(false);
      expect(parsed.error?.issues[0]?.message).toBe(
        'La fecha de vigencia no es válida (formato AAAA-MM-DD)',
      );
    }
  });

  it('activeOn with status CANCELLED -> invalid (400): cancelled memberships never cover a day', () => {
    const parsed = FindAllMembershipsSchema.safeParse({
      activeOn: '2026-11-14',
      status: 'CANCELLED',
    });

    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0]).toMatchObject({
      message:
        'No se puede filtrar por membresías anuladas en una fecha de vigencia',
      path: ['status'],
    });
    expect(
      FindAllMembershipsSchema.safeParse({ status: 'CANCELLED' }).success,
    ).toBe(true);
    expect(
      FindAllMembershipsSchema.safeParse({
        activeOn: '2026-11-14',
        status: 'EXPIRED',
      }).success,
    ).toBe(true);
  });

  it('endDateFrom: YYYY-MM-DD becomes the calendar day at 00:00Z', () => {
    expect(
      FindAllMembershipsSchema.parse({ endDateFrom: '2026-11-14' }),
    ).toEqual({
      endDateFrom: new Date('2026-11-14T00:00:00.000Z'),
      page: 1,
      pageSize: 50,
    });
  });

  it('endDateFrom: rejects anything that is not an existing YYYY-MM-DD day', () => {
    for (const endDateFrom of ['', '2026-02-30', '14/11/2026', 'today']) {
      const parsed = FindAllMembershipsSchema.safeParse({ endDateFrom });
      expect(parsed.success).toBe(false);
      expect(parsed.error?.issues[0]?.message).toBe(
        'La fecha de vencimiento inicial no es válida (formato AAAA-MM-DD)',
      );
    }
  });

  it('endDateFrom with status CANCELLED -> invalid (400): it never returns cancelled memberships', () => {
    const parsed = FindAllMembershipsSchema.safeParse({
      endDateFrom: '2026-11-14',
      status: 'CANCELLED',
    });

    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0]).toMatchObject({
      message:
        'No se puede filtrar por membresías anuladas en una fecha de vencimiento',
      path: ['status'],
    });
  });

  it('rechaza page < 1 y pageSize fuera de 1..100', () => {
    for (const query of [{ page: '0' }, { pageSize: '0' }, { pageSize: '101' }]) {
      expect(FindAllMembershipsSchema.safeParse(query).success).toBe(false);
    }
  });
});

describe('FindMembershipsByCustomerQuerySchema (GET /memberships/customer/:id)', () => {
  it('solo paginación, con valores por defecto', () => {
    expect(FindMembershipsByCustomerQuerySchema.parse({})).toEqual({
      page: 1,
      pageSize: 50,
    });
    expect(
      FindMembershipsByCustomerQuerySchema.parse({ page: '4', pageSize: '5' }),
    ).toEqual({ page: 4, pageSize: 5 });
  });

  it('rechaza paginación inválida y parámetros desconocidos', () => {
    for (const query of [
      { page: '0' },
      { pageSize: '101' },
      { status: 'ACTIVE' },
    ]) {
      expect(
        FindMembershipsByCustomerQuerySchema.safeParse(query).success,
      ).toBe(false);
    }
  });
});
