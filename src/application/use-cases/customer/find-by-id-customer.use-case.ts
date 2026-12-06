import { ApplicationError } from 'src/application/errors/application.error';
import { fromRepositoryError } from 'src/application/errors/error.mapper';
import { CustomerRepository } from 'src/domain/repositories/customer.repository';
import { Result } from 'src/shared/result';
import { FindAllCustomersOutput } from './dtos/find-all-customers.output';
import { CustomerMapper } from 'src/application/mappers/customer.mapper';

export class FindByIdCustomerUseCase {
  constructor(private readonly _customerRepository: CustomerRepository) {}

  async execute(
    userId: string,
  ): Promise<Result<FindAllCustomersOutput, ApplicationError>> {
    const result = await this._customerRepository.findById(userId);

    if (result.isFailure()) {
      return Result.fail(fromRepositoryError(result.getError()));
    }

    const customer = result.getValue();

    if (customer === null) {
      return Result.fail(ApplicationError.notFound('Cliente no encontrado'));
    }

    return Result.ok(CustomerMapper.toResponseFindAllDTO(customer));
  }
}
