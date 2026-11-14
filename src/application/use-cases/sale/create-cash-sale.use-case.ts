import { ApplicationError } from 'src/application/errors/application.error';
import { SaleMapper } from 'src/application/mappers/sale.mapper';
import {
  PaymentTypeEnum,
  Sale,
  SaleStatusEnum,
} from 'src/domain/entities/sale.entity';
import { CashRegisterRepository } from 'src/domain/repositories/cash-register.repository';
import { CustomerRepository } from 'src/domain/repositories/customer.repository';
import { SaleRepository } from 'src/domain/repositories/sale.repository';
import { UserRepository } from 'src/domain/repositories/user.repository';
import { Result } from 'src/shared/result';
import { CreateSaleInput } from './dtos/create-sale.input';
import { CreateSaleOutput } from './dtos/create-sale.output';

export class CreateCashSaleUseCase {
  constructor(
    private readonly saleRepository: SaleRepository,
    private readonly cashRegisterRepository: CashRegisterRepository,
    private readonly userRepository: UserRepository,
    private readonly customerRepository: CustomerRepository,
  ) {}

  async execute(
    userId: string,
    input: CreateSaleInput,
  ): Promise<Result<CreateSaleOutput, ApplicationError>> {
    const userResult = await this.userRepository.findById(userId);

    if (userResult.isFailure()) {
      return Result.fail(
        ApplicationError.infrastructure(userResult.getError().message),
      );
    }

    const user = userResult.getValue();

    if (user === null) {
      return Result.fail(ApplicationError.notFound('Usuario no encontrado'));
    }

    const cashResult = await this.cashRegisterRepository.findById(
      input.cashRegisterId,
    );

    if (cashResult.isFailure()) {
      return Result.fail(
        ApplicationError.infrastructure(cashResult.getError().message),
      );
    }

    const cash = cashResult.getValue();

    if (cash === null) {
      return Result.fail(ApplicationError.notFound('Caja no encontrada'));
    }

    if (cash.isClosed()) {
      return Result.fail(ApplicationError.conflict('Caja cerrada'));
    }

    if (input.customerId !== undefined) {
      const customerResult = await this.customerRepository.findById(
        input.customerId,
      );

      if (customerResult.isFailure()) {
        return Result.fail(
          ApplicationError.infrastructure(customerResult.getError().message),
        );
      }

      const customer = customerResult.getValue();

      if (customer === null) {
        return Result.fail(ApplicationError.notFound('Cliente no encontrado'));
      }
    }

    const saleResult = Sale.create({
      cashRegisterId: input.cashRegisterId,
      userId: user.id,
      customerId: input.customerId,
      paymentType: PaymentTypeEnum.CASH,
      total: input.total,
      pendingBalance: input.pendingBalance,
      status: SaleStatusEnum.PAID,
    });

    if (saleResult.isFailure()) {
      return Result.fail(
        ApplicationError.validation(saleResult.getError().message),
      );
    }

    const sale = saleResult.getValue();

    const saved = await this.saleRepository.create(sale);

    if (saved.isFailure()) {
      return Result.fail(ApplicationError.validation(saved.getError().message));
    }

    return Result.ok(SaleMapper.toResponseDTO(saved.getValue()));
  }
}
