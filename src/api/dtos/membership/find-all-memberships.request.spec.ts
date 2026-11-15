import { FindAllMembershipsSchema } from './find-all-memberships.request';

const CUSTOMER_ID = '66666666-6666-4666-8666-666666666666';

describe('FindAllMembershipsSchema', () => {
  it('acepta customerId y status opcionales', () => {
    expect(FindAllMembershipsSchema.parse({})).toEqual({});
    expect(
      FindAllMembershipsSchema.parse({
        customerId: CUSTOMER_ID,
        status: 'EXPIRED',
      }),
    ).toEqual({ customerId: CUSTOMER_ID, status: 'EXPIRED' });
  });

  it('rechaza customerId no UUID y estado desconocido', () => {
    expect(
      FindAllMembershipsSchema.safeParse({ customerId: 'x' }).success,
    ).toBe(false);
    expect(
      FindAllMembershipsSchema.safeParse({ status: 'PAUSED' }).success,
    ).toBe(false);
  });
});
