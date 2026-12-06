import { Customer } from 'src/domain/entities/customer.entity';
import { RepositoryError } from 'src/domain/errors/repository.error';
import { Result } from 'src/shared/result';
import { InMemoryCustomerRepository } from 'src/test-support/in-memory-customer.repository';
import { ChangeStatusCustomerUseCase } from './change-status-customer.use-case';

const CUSTOMER_ID = '11111111-1111-4111-8111-111111111111';
const UNKNOWN_CUSTOMER_ID = '99999999-9999-4999-8999-999999999999';

function buildScenario(isActive: boolean) {
  const repository = new InMemoryCustomerRepository([
    Customer.fromPersistence({
      id: CUSTOMER_ID,
      firstName: 'Ana',
      lastName: 'Gómez',
      email: 'ana@example.com',
      phone: '3001234567',
      isActive,
      createdAt: new Date('2025-01-01T00:00:00.000Z'),
      updatedAt: new Date('2025-01-01T00:00:00.000Z'),
    }),
  ]);

  return { repository, useCase: new ChangeStatusCustomerUseCase(repository) };
}

describe('ChangeStatusCustomerUseCase', () => {
  describe('without a requested status (toggle)', () => {
    it('deactivates an active customer', async () => {
      const { repository, useCase } = buildScenario(true);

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
      expect(repository.statusUpdatedCustomers).toHaveLength(1);
    });

    it('activates an inactive customer', async () => {
      const { useCase } = buildScenario(false);

      const result = await useCase.execute(CUSTOMER_ID, {});

      expect(result.isSuccess()).toBe(true);
      expect(result.getValue().status).toBe(true);
    });
  });

  describe('with a requested status', () => {
    it('deactivates an active customer when status is false', async () => {
      const { repository, useCase } = buildScenario(true);

      const result = await useCase.execute(CUSTOMER_ID, { status: false });

      expect(result.isSuccess()).toBe(true);
      expect(result.getValue().status).toBe(false);
      expect(repository.statusUpdatedCustomers).toHaveLength(1);
    });

    it('activates an inactive customer when status is true', async () => {
      const { repository, useCase } = buildScenario(false);

      const result = await useCase.execute(CUSTOMER_ID, { status: true });

      expect(result.isSuccess()).toBe(true);
      expect(result.getValue().status).toBe(true);
      expect(repository.statusUpdatedCustomers).toHaveLength(1);
    });

    it('keeps an active customer active without writing when status is true', async () => {
      const { repository, useCase } = buildScenario(true);

      const result = await useCase.execute(CUSTOMER_ID, { status: true });

      expect(result.isSuccess()).toBe(true);
      expect(result.getValue().status).toBe(true);
      expect(repository.statusUpdatedCustomers).toHaveLength(0);
    });

    it('keeps an inactive customer inactive without writing when status is false', async () => {
      const { repository, useCase } = buildScenario(false);

      const result = await useCase.execute(CUSTOMER_ID, { status: false });

      expect(result.isSuccess()).toBe(true);
      expect(result.getValue().status).toBe(false);
      expect(repository.statusUpdatedCustomers).toHaveLength(0);
    });
  });

  it('fails with NOT_FOUND when the customer does not exist', async () => {
    const { useCase } = buildScenario(true);

    const result = await useCase.execute(UNKNOWN_CUSTOMER_ID, { status: true });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().kind).toBe('NOT_FOUND');
  });

  it('fails with VALIDATION when the repository rejects the id', async () => {
    const { repository, useCase } = buildScenario(true);
    jest
      .spyOn(repository, 'findById')
      .mockResolvedValue(
        Result.fail(
          RepositoryError.validation('El ID del cliente no es un UUID válido'),
        ),
      );

    const result = await useCase.execute('not-a-uuid');

    expect(result.isFailure()).toBe(true);
    expect(result.getError().kind).toBe('VALIDATION');
  });
});
