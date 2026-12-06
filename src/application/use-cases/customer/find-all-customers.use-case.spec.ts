import { Customer } from 'src/domain/entities/customer.entity';
import { RepositoryError } from 'src/domain/errors/repository.error';
import { CustomerRepository } from 'src/domain/repositories/customer.repository';
import { Result } from 'src/shared/result';
import { FindAllCustomersUseCase } from './find-all-customers.use-case';

function buildCustomer(props: {
  id: string;
  isActive: boolean;
  email: string | null;
  phone: string | null;
}): Customer {
  return Customer.fromPersistence({
    id: props.id,
    firstName: 'Ana',
    lastName: 'Gómez',
    email: props.email,
    phone: props.phone,
    isActive: props.isActive,
    createdAt: new Date('2025-01-01T00:00:00.000Z'),
    updatedAt: new Date('2025-01-01T00:00:00.000Z'),
  });
}

describe('FindAllCustomersUseCase', () => {
  it('returns active and inactive customers with email, phone and status', async () => {
    const customerRepository = {
      findAll: jest.fn().mockResolvedValue(
        Result.ok([
          buildCustomer({
            id: '11111111-1111-4111-8111-111111111111',
            isActive: true,
            email: 'ana@example.com',
            phone: '3001234567',
          }),
          buildCustomer({
            id: '22222222-2222-4222-8222-222222222222',
            isActive: false,
            email: null,
            phone: null,
          }),
        ]),
      ),
    } as unknown as CustomerRepository;

    const result = await new FindAllCustomersUseCase(
      customerRepository,
    ).execute();

    expect(result.isSuccess()).toBe(true);
    expect(result.getValue()).toEqual([
      {
        id: '11111111-1111-4111-8111-111111111111',
        firstName: 'Ana',
        lastName: 'Gómez',
        email: 'ana@example.com',
        phone: '3001234567',
        status: true,
      },
      {
        id: '22222222-2222-4222-8222-222222222222',
        firstName: 'Ana',
        lastName: 'Gómez',
        email: null,
        phone: null,
        status: false,
      },
    ]);
  });

  it('fails with INFRASTRUCTURE when the database is unavailable', async () => {
    const customerRepository = {
      findAll: jest
        .fn()
        .mockResolvedValue(Result.fail(RepositoryError.unavailable())),
    } as unknown as CustomerRepository;

    const result = await new FindAllCustomersUseCase(
      customerRepository,
    ).execute();

    expect(result.isFailure()).toBe(true);
    expect(result.getError().kind).toBe('INFRASTRUCTURE');
  });
});
