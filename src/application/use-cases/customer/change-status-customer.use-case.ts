import { CustomerRepository } from 'src/domain/repositories/customer.repository';
import { Result } from 'src/shared/result';
import { CreateCustomerOutput } from './dtos/create-customer.output';
import { ApplicationError } from 'src/application/errors/application.error';
import {
  fromDomainError,
  fromRepositoryError,
} from 'src/application/errors/error.mapper';
import { CustomerMapper } from 'src/application/mappers/customer.mapper';
import { ChangeCustomerStatusInput } from './dtos/change-customer-status.input';

export class ChangeStatusCustomerUseCase {
  constructor(private readonly _customerRepository: CustomerRepository) {}

  /**
   * With `input.status` the customer is set to that state (idempotent: no
   * write when it already is). Without it the current state is toggled.
   */
  async execute(
    id: string,
    input: ChangeCustomerStatusInput = {},
  ): Promise<Result<CreateCustomerOutput, ApplicationError>> {
    const customerResult = await this._customerRepository.findById(id);

    if (customerResult.isFailure()) {
      return Result.fail(fromRepositoryError(customerResult.getError()));
    }

    const customer = customerResult.getValue();

    if (customer === null) {
      return Result.fail(ApplicationError.notFound('Cliente no encontrado'));
    }

    const targetStatus = input.status ?? !customer.isActive;

    if (targetStatus === customer.isActive) {
      return Result.ok(CustomerMapper.toResponseDTO(customer));
    }

    const changedResult = targetStatus
      ? customer.activate()
      : customer.deactivate();

    if (changedResult.isFailure()) {
      return Result.fail(fromDomainError(changedResult.getError()));
    }

    const updateResult = await this._customerRepository.updateStatus(
      changedResult.getValue(),
    );

    if (updateResult.isFailure()) {
      return Result.fail(fromRepositoryError(updateResult.getError()));
    }

    return Result.ok(CustomerMapper.toResponseDTO(updateResult.getValue()));
  }
}
