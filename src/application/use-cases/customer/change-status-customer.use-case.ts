import { CustomerRepository } from 'src/domain/repositories/customer.repository';
import { Result } from 'src/shared/result';
import { CreateCustomerOutput } from './dtos/create-customer.output';
import { ApplicationError } from 'src/application/errors/application.error';
import { CustomerMapper } from 'src/application/mappers/customer.mapper';

export class ChangeStatusCustomerUseCase {
  constructor(private readonly _customerRepository: CustomerRepository) {}

  async execute(
    id: string,
  ): Promise<Result<CreateCustomerOutput, ApplicationError>> {
    const customerResult = await this._customerRepository.findById(id);

    if (customerResult.isFailure()) {
      return Result.fail(
        new ApplicationError('Error interno', 'INFRASTRUCTURE'),
      );
    }

    const customer = customerResult.getValue();

    if (customer === null) {
      return Result.fail(
        new ApplicationError('Cliente no encontrado', 'NOT_FOUND'),
      );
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
      const kind =
        updateResult.getError().code === 'NOT_FOUND'
          ? 'NOT_FOUND'
          : 'INFRASTRUCTURE';
      return Result.fail(
        new ApplicationError('No se pudo actualizar el cliente', kind),
      );
    }

    return Result.ok(CustomerMapper.toResponseDTO(updateResult.getValue()));
  }
}
