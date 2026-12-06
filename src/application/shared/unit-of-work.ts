import { CashRegisterRepository } from 'src/domain/repositories/cash-register.repository';
import { CustomerRepository } from 'src/domain/repositories/customer.repository';
import { InventoryMovementRepository } from 'src/domain/repositories/inventory-movement.repository';
import { MembershipPlanRepository } from 'src/domain/repositories/membership-plan.repository';
import { MembershipRepository } from 'src/domain/repositories/membership.repository';
import { PaymentRepository } from 'src/domain/repositories/payment.repository';
import { ProductRepository } from 'src/domain/repositories/product.repository';
import { SaleItemRepository } from 'src/domain/repositories/sale-item.repository';
import { SaleRepository } from 'src/domain/repositories/sale.repository';
import { UserRepository } from 'src/domain/repositories/user.repository';
import { Result } from 'src/shared/result';

export interface UnitOfWorkRepositories {
  userRepository: UserRepository;
  customerRepository: CustomerRepository;
  membershipPlanRepository: MembershipPlanRepository;
  productRepository: ProductRepository;
  inventoryMovementRepository: InventoryMovementRepository;
  saleRepository: SaleRepository;
  cashRegisterRepository: CashRegisterRepository;
  paymentRepository: PaymentRepository;
  saleItemRepository: SaleItemRepository;
  membershipRepository: MembershipRepository;
}

export abstract class UnitOfWork {
  /**
   * Ejecuta un trabajo dentro de una transacción.
   * Los repositorios que se reciben ya están vinculados a esa transacción.
   *
   * Solo hay rollback si `work` LANZA; si devuelve un valor (aunque sea un
   * Result fallido) la transacción se confirma.
   *
   * Nivel de aislamiento: el de la base de datos (READ COMMITTED en
   * PostgreSQL). El cierre de caja depende de ello: cada sentencia ve lo
   * confirmado antes de que empiece (ver CloseCashRegisterUseCase).
   */
  abstract execute<T>(
    work: (repos: UnitOfWorkRepositories) => Promise<T>,
  ): Promise<Result<T, Error>>;
}
