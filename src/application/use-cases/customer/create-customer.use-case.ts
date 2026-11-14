import { CreateCustomerInput } from './dtos/create-customer.input';
import { Result } from 'src/shared/result';
import { CreateCustomerOutput } from './dtos/create-customer.output';
import { ApplicationError } from 'src/application/errors/application.error';
import { Customer } from 'src/domain/entities/customer.entity';
import { CustomerMapper } from 'src/application/mappers/customer.mapper';
import { CustomerRepository } from 'src/domain/repositories/customer.repository';

export class CreateCustomerUseCase {
  constructor(private readonly _customerRepository: CustomerRepository) {}

  async execute(
    input: CreateCustomerInput,
  ): Promise<Result<CreateCustomerOutput, ApplicationError>> {
    const customerDomain = Customer.create({
      firstName: input.firstName,
      lastName: input.lastName,
      email: input.email ?? null,
      phone: input.phone ?? null,
    });

    if (customerDomain.isFailure()) {
      return Result.fail(
        new ApplicationError(
          customerDomain.getError().message,
          'INFRASTRUCTURE',
        ),
      );
    }

    const customer = customerDomain.getValue();

    if (customer.email) {
      const existingUser = await this._customerRepository.findByEmail(
        customer.email,
      );

      if (existingUser.isFailure()) {
        return Result.fail(
          new ApplicationError(
            customerDomain.getError().message,
            'INFRASTRUCTURE',
          ),
        );
      }

      if (existingUser.getValue() !== null) {
        return Result.fail(
          ApplicationError.conflict('El correo ya esta en uso.'),
        );
      }
    }

    if (customer.phone) {
      const existingUser = await this._customerRepository.findByPhone(
        customer.phone,
      );

      if (existingUser.isFailure()) {
        return Result.fail(
          new ApplicationError(
            customerDomain.getError().message,
            'INFRASTRUCTURE',
          ),
        );
      }

      if (existingUser.getValue() !== null) {
        return Result.fail(
          ApplicationError.conflict('El teléfono ya esta en uso.'),
        );
      }
    }

    const createdCustomer = await this._customerRepository.create(customer);

    if (createdCustomer.isFailure()) {
      throw new ApplicationError(
        createdCustomer.getError().message,
        'CONFLICT',
      );
    }

    return Result.ok(CustomerMapper.toResponseDTO(createdCustomer.getValue()));
  }
}
