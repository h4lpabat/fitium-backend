import { UpdateCustomerSchema } from './update-customer.request';

describe('UpdateCustomerSchema', () => {
  it('accepts null to clear email and phone', () => {
    expect(UpdateCustomerSchema.parse({ email: null, phone: null })).toEqual({
      email: null,
      phone: null,
    });
  });

  it('accepts an empty string to clear email and phone', () => {
    expect(UpdateCustomerSchema.parse({ email: '', phone: '' })).toEqual({
      email: '',
      phone: '',
    });
  });

  it('keeps omitted fields absent (unchanged)', () => {
    expect(UpdateCustomerSchema.parse({ firstName: 'Anabel' })).toEqual({
      firstName: 'Anabel',
    });
  });

  it('rejects an invalid email or phone', () => {
    expect(
      UpdateCustomerSchema.safeParse({ email: 'not-an-email' }).success,
    ).toBe(false);
    expect(UpdateCustomerSchema.safeParse({ phone: '12' }).success).toBe(false);
  });

  it('rejects an empty body', () => {
    expect(UpdateCustomerSchema.safeParse({}).success).toBe(false);
  });
});
