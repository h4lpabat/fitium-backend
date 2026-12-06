import { CustomerRepository } from 'src/domain/repositories/customer.repository';
import { Result } from 'src/shared/result';
import { CreateCustomerOutput } from './dtos/create-customer.output';
import { ApplicationError } from 'src/application/errors/application.error';
import {
  fromDomainError,
  fromRepositoryError,
} from 'src/application/errors/error.mapper';
import { UpdateCustomerInput } from './dtos/update-customer.input';
import { CustomerMapper } from 'src/application/mappers/customer.mapper';
import { Customer } from 'src/domain/entities/customer.entity';
import { DomainError } from 'src/domain/errors/domain.error';

export class UpdateCustomerUseCase {
  constructor(private readonly _customerRepository: CustomerRepository) {}

  async execute(
    customerId: string,
    input: UpdateCustomerInput,
  ): Promise<Result<CreateCustomerOutput, ApplicationError>> {
    const result = await this._customerRepository.findById(customerId);

    if (result.isFailure()) {
      return Result.fail(fromRepositoryError(result.getError()));
    }

    const customer = result.getValue();

    if (customer === null) {
      return Result.fail(ApplicationError.notFound('Cliente no encontrado'));
    }

    const changedResult = this.applyChanges(customer, input);

    if (changedResult.isFailure()) {
      return Result.fail(fromDomainError(changedResult.getError()));
    }

    const updatedCustomer = changedResult.getValue();

    const uniquenessResult = await this.ensureContactIsUnique(
      customer,
      updatedCustomer,
    );

    if (uniquenessResult.isFailure()) {
      return Result.fail(uniquenessResult.getError());
    }

    const savedCustomer =
      await this._customerRepository.update(updatedCustomer);

    if (savedCustomer.isFailure()) {
      return Result.fail(fromRepositoryError(savedCustomer.getError()));
    }

    return Result.ok(CustomerMapper.toResponseDTO(savedCustomer.getValue()));
  }

  /**
   * Omitted fields stay unchanged. Email and phone are passed as received:
   * the entity maps '' / whitespace / null to null and rejects non-strings.
   */
  private applyChanges(
    customer: Customer,
    input: UpdateCustomerInput,
  ): Result<Customer, DomainError> {
    let updatedCustomer = customer;

    if (input.firstName !== undefined) {
      const result = updatedCustomer.changeFirstName(input.firstName);
      if (result.isFailure()) return result;
      updatedCustomer = result.getValue();
    }

    if (input.lastName !== undefined) {
      const result = updatedCustomer.changeLastName(input.lastName);
      if (result.isFailure()) return result;
      updatedCustomer = result.getValue();
    }

    if (input.email !== undefined) {
      const result = updatedCustomer.changeEmail(input.email);
      if (result.isFailure()) return result;
      updatedCustomer = result.getValue();
    }

    if (input.phone !== undefined) {
      const result = updatedCustomer.changePhone(input.phone);
      if (result.isFailure()) return result;
      updatedCustomer = result.getValue();
    }

    return Result.ok(updatedCustomer);
  }

  /**
   * Email and phone must not belong to another customer. Only checked when the
   * normalized value actually changes, so legacy data does not block edits of
   * other fields.
   */
  private async ensureContactIsUnique(
    original: Customer,
    updated: Customer,
  ): Promise<Result<void, ApplicationError>> {
    if (updated.email !== null && updated.email !== original.email) {
      const existingResult = await this._customerRepository.findByEmail(
        updated.email,
      );

      if (existingResult.isFailure()) {
        return Result.fail(fromRepositoryError(existingResult.getError()));
      }

      const existing = existingResult.getValue();

      if (existing !== null && existing.id !== original.id) {
        return Result.fail(
          ApplicationError.conflict('El correo ya esta en uso.'),
        );
      }
    }

    if (updated.phone !== null && updated.phone !== original.phone) {
      const existingResult = await this._customerRepository.findByPhone(
        updated.phone,
      );

      if (existingResult.isFailure()) {
        return Result.fail(fromRepositoryError(existingResult.getError()));
      }

      const existing = existingResult.getValue();

      if (existing !== null && existing.id !== original.id) {
        return Result.fail(
          ApplicationError.conflict('El teléfono ya esta en uso.'),
        );
      }
    }

    return Result.ok(undefined);
  }
}
