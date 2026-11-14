import { CustomerRepository } from 'src/domain/repositories/customer.repository';
import { InventoryMovementRepository } from 'src/domain/repositories/inventory-movement.repository';
import { MembershipPlanRepository } from 'src/domain/repositories/membership-plan.repository';
import { ProductRepository } from 'src/domain/repositories/product.repository';
import { UserRepository } from 'src/domain/repositories/user.repository';
import { Result } from 'src/shared/result';

export interface UnitOfWorkRepositories {
  userRepository: UserRepository;
  customerRepository: CustomerRepository;
  membershipPlanRepository: MembershipPlanRepository;
  productRepository: ProductRepository;
  inventoryMovementRepository: InventoryMovementRepository;
}

export abstract class UnitOfWork {
  /**
   * Ejecuta un trabajo dentro de una transacción.
   * Los repositorios que se reciben ya están vinculados a esa transacción.
   */
  abstract execute<T>(
    work: (repos: UnitOfWorkRepositories) => Promise<T>,
  ): Promise<Result<T, Error>>;
}
