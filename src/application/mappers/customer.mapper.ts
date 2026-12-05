import { Customer } from 'src/domain/entities/customer.entity';
import { CreateCustomerOutput } from '../use-cases/customer/dtos/create-customer.output';
import { FindAllCustomersOutput } from '../use-cases/customer/dtos/find-all-customers.output';
import { CustomerHistoryCustomerOutput } from '../use-cases/customer/dtos/get-customer-history.output';

export class CustomerMapper {
  static toResponseDTO(customer: Customer): CreateCustomerOutput {
    if (!customer.isPersisted()) {
      throw new Error('El cliente no está persistido');
    }

    return {
      id: customer.id as string,
      firstName: customer.firstName,
      lastName: customer.lastName,
    };
  }

  static toResponseFindAllDTO(customer: Customer): FindAllCustomersOutput {
    if (!customer.isPersisted()) {
      throw new Error('El cliente no está persistido');
    }

    return {
      id: customer.id as string,
      firstName: customer.firstName,
      lastName: customer.lastName,
      email: customer.email ?? null,
      phone: customer.phone ?? null,
    };
  }

  static toHistoryDTO(customer: Customer): CustomerHistoryCustomerOutput {
    if (!customer.isPersisted()) {
      throw new Error('El cliente no está persistido');
    }

    return {
      id: customer.id as string,
      firstName: customer.firstName,
      lastName: customer.lastName,
      email: customer.email ?? null,
      phone: customer.phone ?? null,
      status: customer.isActive,
    };
  }
}
