import { CustomerRepository } from 'src/domain/repositories/customer.repository';
import { Result } from 'src/shared/result';
import { CreateCustomerOutput } from './dtos/create-customer.output';
import { ApplicationError } from 'src/application/errors/application.error';
import { CustomerMapper } from 'src/application/mappers/customer.mapper';
import { fromRepositoryError } from 'src/application/errors/error.mapper';

export class ChangeStatusCustomerUseCase {
  constructor(private readonly _customerRepository: CustomerRepository) {}

  async execute(
    id: string,
  ): Promise<Result<CreateCustomerOutput, ApplicationError>> {
    const customerResult = await this._customerRepository.findById(id);

    if (customerResult.isFailure()) {
      return Result.fail(fromRepositoryError(customerResult.getError()));
    }

    const customer = customerResult.getValue();

    if (customer === null) {
      return Result.fail(ApplicationError.notFound('Cliente no encontrado'));
    }

    let updatedCustomer = customer;

    if (updatedCustomer.isActive) {
      const result = updatedCustomer.deactivate();

      if (result.isFailure()) {
        return Result.ok(CustomerMapper.toResponseDTO(customer));
      }

      updatedCustomer = result.getValue();
    } else {
      const result = updatedCustomer.activate();

      if (result.isFailure()) {
        return Result.ok(CustomerMapper.toResponseDTO(customer));
      }

      updatedCustomer = result.getValue();
    }

    const updateResult =
      await this._customerRepository.updateStatus(updatedCustomer);
    if (updateResult.isFailure()) {
      return Result.fail(fromRepositoryError(updateResult.getError()));
    }

    return Result.ok(CustomerMapper.toResponseDTO(updateResult.getValue()));
  }
}
