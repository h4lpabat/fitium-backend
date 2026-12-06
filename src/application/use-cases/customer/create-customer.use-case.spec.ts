import { Customer } from 'src/domain/entities/customer.entity';
import { CustomerRepository } from 'src/domain/repositories/customer.repository';
import { Result } from 'src/shared/result';
import { CreateCustomerUseCase } from './create-customer.use-case';

const CUSTOMER_ID = '11111111-1111-4111-8111-111111111111';

describe('CreateCustomerUseCase', () => {
  it('returns the created customer with email, phone and status', async () => {
    const customerRepository = {
      findByEmail: jest.fn().mockResolvedValue(Result.ok(null)),
      findByPhone: jest.fn().mockResolvedValue(Result.ok(null)),
      create: jest.fn().mockImplementation(async (customer: Customer) =>
        Result.ok(
          Customer.fromPersistence({
            id: CUSTOMER_ID,
            firstName: customer.firstName,
            lastName: customer.lastName,
            email: customer.email,
            phone: customer.phone,
            isActive: customer.isActive,
            createdAt: new Date('2025-01-01T00:00:00.000Z'),
            updatedAt: new Date('2025-01-01T00:00:00.000Z'),
          }),
        ),
      ),
    } as unknown as CustomerRepository;

    const result = await new CreateCustomerUseCase(customerRepository).execute(
      {
        firstName: 'Ana',
        lastName: 'Gómez',
        email: 'ANA@example.com',
        phone: '300 123 4567',
      },
    );

    expect(result.isSuccess()).toBe(true);
    expect(result.getValue()).toEqual({
      id: CUSTOMER_ID,
      firstName: 'Ana',
      lastName: 'Gómez',
      email: 'ana@example.com',
      phone: '3001234567',
      status: true,
    });
  });
});
