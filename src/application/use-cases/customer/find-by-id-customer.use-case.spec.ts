import { Customer } from 'src/domain/entities/customer.entity';
import { RepositoryError } from 'src/domain/errors/repository.error';
import { CustomerRepository } from 'src/domain/repositories/customer.repository';
import { Result } from 'src/shared/result';
import { FindByIdCustomerUseCase } from './find-by-id-customer.use-case';

const CUSTOMER_ID = '11111111-1111-4111-8111-111111111111';

function buildUseCase(findById: jest.Mock) {
  const customerRepository = { findById } as unknown as CustomerRepository;
  return new FindByIdCustomerUseCase(customerRepository);
}

describe('FindByIdCustomerUseCase', () => {
  it('returns the customer with email, phone and status', async () => {
    const useCase = buildUseCase(
      jest.fn().mockResolvedValue(
        Result.ok(
          Customer.fromPersistence({
            id: CUSTOMER_ID,
            firstName: 'Ana',
            lastName: 'Gómez',
            email: 'ana@example.com',
            phone: '3001234567',
            isActive: false,
            createdAt: new Date('2025-01-01T00:00:00.000Z'),
            updatedAt: new Date('2025-01-01T00:00:00.000Z'),
          }),
        ),
      ),
    );

    const result = await useCase.execute(CUSTOMER_ID);

    expect(result.isSuccess()).toBe(true);
    expect(result.getValue()).toEqual({
      id: CUSTOMER_ID,
      firstName: 'Ana',
      lastName: 'Gómez',
      email: 'ana@example.com',
      phone: '3001234567',
      status: false,
    });
  });

  it('fails with NOT_FOUND when the customer does not exist', async () => {
    const useCase = buildUseCase(jest.fn().mockResolvedValue(Result.ok(null)));

    const result = await useCase.execute(CUSTOMER_ID);

    expect(result.isFailure()).toBe(true);
    expect(result.getError().kind).toBe('NOT_FOUND');
  });

  it('fails with VALIDATION when the repository rejects the id', async () => {
    const useCase = buildUseCase(
      jest
        .fn()
        .mockResolvedValue(
          Result.fail(
            RepositoryError.validation('El ID del cliente no es un UUID válido'),
          ),
        ),
    );

    const result = await useCase.execute('not-a-uuid');

    expect(result.isFailure()).toBe(true);
    expect(result.getError().kind).toBe('VALIDATION');
  });
});
