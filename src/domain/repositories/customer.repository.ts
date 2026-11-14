import { Result } from 'src/shared/result';
import { Customer } from '../entities/customer.entity';
import { RepositoryError } from '../errors/repository.error';

export interface CustomerRepository {
  create(customer: Customer): Promise<Result<Customer, RepositoryError>>;
  update(customer: Customer): Promise<Result<Customer, RepositoryError>>;
  updateStatus(customer: Customer): Promise<Result<Customer, RepositoryError>>;
  findAll(): Promise<Result<Customer[], RepositoryError>>;
  findById(
    customerId: string,
  ): Promise<Result<Customer | null, RepositoryError>>;
  findByEmail(email: string): Promise<Result<Customer | null, RepositoryError>>;
  findByPhone(phone: string): Promise<Result<Customer | null, RepositoryError>>;
}
