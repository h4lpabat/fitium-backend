import { ApplicationError } from 'src/application/errors/application.error';
import { CustomerRepository } from 'src/domain/repositories/customer.repository';
import { Result } from 'src/shared/result';
import { FindAllCustomersOutput } from './dtos/find-all-customers.output';
import { CustomerMapper } from 'src/application/mappers/customer.mapper';

export class FindAllCustomersUseCase {
  constructor(private readonly _customerRepository: CustomerRepository) {}

  async execute(): Promise<Result<FindAllCustomersOutput[], ApplicationError>> {
    const result = await this._customerRepository.findAll();

    if (result.isFailure()) {
      return Result.fail(
        new ApplicationError(result.getError().message, 'CONFLICT'),
      );
    }

    const customers = result.getValue();

    return Result.ok(
      customers.map((customer) =>
        CustomerMapper.toResponseFindAllDTO(customer),
      ),
    );
  }
}
