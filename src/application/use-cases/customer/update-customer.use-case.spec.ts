import { Customer } from 'src/domain/entities/customer.entity';
import { RepositoryError } from 'src/domain/errors/repository.error';
import { Result } from 'src/shared/result';
import { InMemoryCustomerRepository } from 'src/test-support/in-memory-customer.repository';
import { UpdateCustomerUseCase } from './update-customer.use-case';

const CUSTOMER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_CUSTOMER_ID = '22222222-2222-4222-8222-222222222222';
const UNKNOWN_CUSTOMER_ID = '99999999-9999-4999-8999-999999999999';

function buildCustomer(props: {
  id: string;
  email: string | null;
  phone: string | null;
}): Customer {
  return Customer.fromPersistence({
    id: props.id,
    firstName: 'Ana',
    lastName: 'Gómez',
    email: props.email,
    phone: props.phone,
    isActive: true,
    createdAt: new Date('2025-01-01T00:00:00.000Z'),
    updatedAt: new Date('2025-01-01T00:00:00.000Z'),
  });
}

function buildScenario() {
  const repository = new InMemoryCustomerRepository([
    buildCustomer({
      id: CUSTOMER_ID,
      email: 'ana@example.com',
      phone: '3001234567',
    }),
    buildCustomer({
      id: OTHER_CUSTOMER_ID,
      email: 'other@example.com',
      phone: '3109876543',
    }),
  ]);

  return { repository, useCase: new UpdateCustomerUseCase(repository) };
}

describe('UpdateCustomerUseCase', () => {
  it('updates email and phone normalized and returns the full customer', async () => {
    const { repository, useCase } = buildScenario();

    const result = await useCase.execute(CUSTOMER_ID, {
      email: '  NEW@Example.com ',
      phone: '+57 311-222-3344',
    });

    expect(result.isSuccess()).toBe(true);
    expect(result.getValue()).toEqual({
      id: CUSTOMER_ID,
      firstName: 'Ana',
      lastName: 'Gómez',
      email: 'new@example.com',
      phone: '3112223344',
      status: true,
    });
    expect(repository.updatedCustomers).toHaveLength(1);
  });

  it('clears email with an empty string and phone with null', async () => {
    const { useCase } = buildScenario();

    const result = await useCase.execute(CUSTOMER_ID, {
      email: '',
      phone: null,
    });

    expect(result.isSuccess()).toBe(true);
    expect(result.getValue().email).toBeNull();
    expect(result.getValue().phone).toBeNull();
  });

  it('keeps email and phone unchanged when they are omitted', async () => {
    const { useCase } = buildScenario();

    const result = await useCase.execute(CUSTOMER_ID, { firstName: 'Anabel' });

    expect(result.isSuccess()).toBe(true);
    expect(result.getValue()).toMatchObject({
      firstName: 'Anabel',
      email: 'ana@example.com',
      phone: '3001234567',
    });
  });

  it('fails with NOT_FOUND when the customer does not exist', async () => {
    const { repository, useCase } = buildScenario();

    const result = await useCase.execute(UNKNOWN_CUSTOMER_ID, {
      email: 'a@b.co',
    });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().kind).toBe('NOT_FOUND');
    expect(repository.updatedCustomers).toHaveLength(0);
  });

  it('fails with CONFLICT when the email belongs to another customer', async () => {
    const { repository, useCase } = buildScenario();

    const result = await useCase.execute(CUSTOMER_ID, {
      email: 'OTHER@example.com',
    });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().kind).toBe('CONFLICT');
    expect(repository.updatedCustomers).toHaveLength(0);
  });

  it('fails with CONFLICT when the phone belongs to another customer', async () => {
    const { repository, useCase } = buildScenario();

    const result = await useCase.execute(CUSTOMER_ID, {
      phone: '310 987 6543',
    });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().kind).toBe('CONFLICT');
    expect(repository.updatedCustomers).toHaveLength(0);
  });

  it('allows sending the customer own email and phone again', async () => {
    const { useCase } = buildScenario();

    const result = await useCase.execute(CUSTOMER_ID, {
      email: 'ANA@example.com',
      phone: '300 123 4567',
    });

    expect(result.isSuccess()).toBe(true);
  });

  it('fails with VALIDATION when the email format is invalid', async () => {
    const { repository, useCase } = buildScenario();

    const result = await useCase.execute(CUSTOMER_ID, { email: 'not-an-email' });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().kind).toBe('VALIDATION');
    expect(repository.updatedCustomers).toHaveLength(0);
  });

  it('fails with VALIDATION when a falsy non-string email is received', async () => {
    const { repository, useCase } = buildScenario();

    const result = await useCase.execute(CUSTOMER_ID, {
      email: 0 as unknown as string,
    });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().kind).toBe('VALIDATION');
    expect(repository.updatedCustomers).toHaveLength(0);
  });

  it('fails with VALIDATION when an empty name is sent instead of ignoring it', async () => {
    const { repository, useCase } = buildScenario();

    const result = await useCase.execute(CUSTOMER_ID, { firstName: '' });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().kind).toBe('VALIDATION');
    expect(repository.updatedCustomers).toHaveLength(0);
  });

  it('fails with VALIDATION when the repository rejects the id', async () => {
    const { repository, useCase } = buildScenario();
    jest
      .spyOn(repository, 'findById')
      .mockResolvedValue(
        Result.fail(
          RepositoryError.validation('El ID del cliente no es un UUID válido'),
        ),
      );

    const result = await useCase.execute('not-a-uuid', { firstName: 'Anabel' });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().kind).toBe('VALIDATION');
  });
});
