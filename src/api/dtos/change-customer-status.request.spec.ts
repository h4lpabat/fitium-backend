import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ChangeCustomerStatusRequestDto } from './change-customer-status.request';

async function validationErrorsFor(body: object) {
  const request = plainToInstance(ChangeCustomerStatusRequestDto, body);
  return validate(request, { whitelist: true, forbidNonWhitelisted: true });
}

describe('ChangeCustomerStatusRequestDto', () => {
  it('accepts an empty body', async () => {
    expect(await validationErrorsFor({})).toHaveLength(0);
  });

  it('accepts a boolean status', async () => {
    expect(await validationErrorsFor({ status: false })).toHaveLength(0);
  });

  it('rejects a non-boolean status', async () => {
    expect(await validationErrorsFor({ status: 'yes' })).toHaveLength(1);
  });

  it('rejects unknown properties', async () => {
    expect(await validationErrorsFor({ active: true })).toHaveLength(1);
  });
});
