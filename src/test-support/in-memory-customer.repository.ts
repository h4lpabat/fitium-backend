import { Customer } from 'src/domain/entities/customer.entity';
import { RepositoryError } from 'src/domain/errors/repository.error';
import { CustomerRepository } from 'src/domain/repositories/customer.repository';
import { Result } from 'src/shared/result';

/**
 * In-memory test double for `CustomerRepository`. Stores customers by id and
 * records every write so specs can assert on persistence side effects.
 */
export class InMemoryCustomerRepository implements CustomerRepository {
  private readonly customersById = new Map<string, Customer>();

  readonly updatedCustomers: Customer[] = [];
  readonly statusUpdatedCustomers: Customer[] = [];

  constructor(initialCustomers: Customer[] = []) {
    initialCustomers.forEach((customer) =>
      this.customersById.set(customer.id as string, customer),
    );
  }

  async create(customer: Customer): Promise<Result<Customer, RepositoryError>> {
    const id = `00000000-0000-4000-8000-${String(this.customersById.size + 1).padStart(12, '0')}`;
    const persisted = Customer.fromPersistence({
      id,
      firstName: customer.firstName,
      lastName: customer.lastName,
      email: customer.email,
      phone: customer.phone,
      isActive: customer.isActive,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    this.customersById.set(id, persisted);
    return Result.ok(persisted);
  }

  async update(customer: Customer): Promise<Result<Customer, RepositoryError>> {
    if (!this.customersById.has(customer.id as string)) {
      return Result.fail(RepositoryError.notFound());
    }
    this.customersById.set(customer.id as string, customer);
    this.updatedCustomers.push(customer);
    return Result.ok(customer);
  }

  async updateStatus(
    customer: Customer,
  ): Promise<Result<Customer, RepositoryError>> {
    if (!this.customersById.has(customer.id as string)) {
      return Result.fail(RepositoryError.notFound());
    }
    this.customersById.set(customer.id as string, customer);
    this.statusUpdatedCustomers.push(customer);
    return Result.ok(customer);
  }

  async findAll(): Promise<Result<Customer[], RepositoryError>> {
    return Result.ok([...this.customersById.values()]);
  }

  async findById(
    customerId: string,
  ): Promise<Result<Customer | null, RepositoryError>> {
    return Result.ok(this.customersById.get(customerId) ?? null);
  }

  async findByEmail(
    email: string,
  ): Promise<Result<Customer | null, RepositoryError>> {
    const found = [...this.customersById.values()].find(
      (customer) => customer.email === email,
    );
    return Result.ok(found ?? null);
  }

  async findByPhone(
    phone: string,
  ): Promise<Result<Customer | null, RepositoryError>> {
    const found = [...this.customersById.values()].find(
      (customer) => customer.phone === phone,
    );
    return Result.ok(found ?? null);
  }
}
