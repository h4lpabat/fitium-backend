import { ChangeCustomerStatusSchema } from './change-customer-status.request';

describe('ChangeCustomerStatusSchema', () => {
  it('accepts an empty body (toggle)', () => {
    expect(ChangeCustomerStatusSchema.safeParse({}).success).toBe(true);
  });

  it('accepts a missing body (toggle)', () => {
    expect(ChangeCustomerStatusSchema.safeParse(undefined).success).toBe(true);
  });

  it('accepts a boolean status', () => {
    expect(ChangeCustomerStatusSchema.parse({ status: false })).toEqual({
      status: false,
    });
  });

  it('rejects a non-boolean status', () => {
    for (const status of ['yes', 'true', 1, null]) {
      expect(ChangeCustomerStatusSchema.safeParse({ status }).success).toBe(
        false,
      );
    }
  });

  it('rejects unknown properties', () => {
    expect(ChangeCustomerStatusSchema.safeParse({ active: true }).success).toBe(
      false,
    );
  });
});
