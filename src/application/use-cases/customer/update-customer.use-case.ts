import { CustomerRepository } from 'src/domain/repositories/customer.repository';
import { Result } from 'src/shared/result';
import { CreateCustomerOutput } from './dtos/create-customer.output';
import { ApplicationError } from 'src/application/errors/application.error';
import { UpdateCustomerInput } from './dtos/update-customer.input';
import { CustomerMapper } from 'src/application/mappers/customer.mapper';

export class UpdateCustomerUseCase {
  constructor(private readonly _customerRepository: CustomerRepository) {}

  async execute(
    customerId: string,
    input: UpdateCustomerInput,
  ): Promise<Result<CreateCustomerOutput, ApplicationError>> {
    const result = await this._customerRepository.findById(customerId);

    if (result.isFailure()) {
      return Result.fail(
        new ApplicationError(result.getError().message, 'CONFLICT'),
      );
    }

    const customer = result.getValue();

    let updatedCustomer = customer;

    if (input.firstName) {
      const result = updatedCustomer.changeFirstName(input.firstName);
      if (result.isFailure()) {
        return Result.fail(
          new ApplicationError(result.getError().message, 'CONFLICT'),
        );
      }
      updatedCustomer = result.getValue();
    }

    if (input.lastName) {
      const result = updatedCustomer.changeLastName(input.lastName);
      if (result.isFailure()) {
        return Result.fail(
          new ApplicationError(result.getError().message, 'CONFLICT'),
        );
      }
      updatedCustomer = result.getValue();
    }

    if (input.email !== undefined) {
      const result = updatedCustomer.changeEmail(input.email || null);
      if (result.isFailure()) {
        return Result.fail(
          new ApplicationError(result.getError().message, 'CONFLICT'),
        );
      }
      updatedCustomer = result.getValue();
    }

    if (input.phone !== undefined) {
      const result = updatedCustomer.changePhone(input.phone || null);
      if (result.isFailure()) {
        return Result.fail(
          new ApplicationError(result.getError().message, 'CONFLICT'),
        );
      }
      updatedCustomer = result.getValue();
    }

    const savedCustomer =
      await this._customerRepository.update(updatedCustomer);

    if (savedCustomer.isFailure()) {
      return Result.fail(
        new ApplicationError(savedCustomer.getError().message, 'CONFLICT'),
      );
    }

    return Result.ok(CustomerMapper.toResponseDTO(savedCustomer.getValue()));
  }
}
