import { ApplicationError } from 'src/application/errors/application.error';
import { fromRepositoryError } from 'src/application/errors/error.mapper';
import { CustomerMapper } from 'src/application/mappers/customer.mapper';
import { MembershipMapper } from 'src/application/mappers/membership.mapper';
import { SaleMapper } from 'src/application/mappers/sale.mapper';
import { SaleStatusEnum } from 'src/domain/entities/sale.entity';
import { CustomerRepository } from 'src/domain/repositories/customer.repository';
import { MembershipPlanRepository } from 'src/domain/repositories/membership-plan.repository';
import { MembershipRepository } from 'src/domain/repositories/membership.repository';
import { SaleRepository } from 'src/domain/repositories/sale.repository';
import { toBusinessCalendarDate } from 'src/shared/business-calendar';
import { Result } from 'src/shared/result';
import { GetCustomerHistoryOutput } from './dtos/get-customer-history.output';

export class GetCustomerHistoryUseCase {
  constructor(
    private readonly _customerRepository: CustomerRepository,
    private readonly _saleRepository: SaleRepository,
    private readonly _membershipRepository: MembershipRepository,
    private readonly _membershipPlanRepository: MembershipPlanRepository,
  ) {}

  async execute(
    customerId: string,
  ): Promise<Result<GetCustomerHistoryOutput, ApplicationError>> {
    const customerResult = await this._customerRepository.findById(customerId);

    if (customerResult.isFailure()) {
      return Result.fail(fromRepositoryError(customerResult.getError()));
    }

    const customer = customerResult.getValue();

    if (customer === null) {
      return Result.fail(ApplicationError.notFound('Cliente no encontrado'));
    }

    const [salesResult, membershipsResult] = await Promise.all([
      this._saleRepository.findAll({ customerId }),
      this._membershipRepository.findAllByMemberId(customerId),
    ]);

    if (salesResult.isFailure()) {
      return Result.fail(fromRepositoryError(salesResult.getError()));
    }

    if (membershipsResult.isFailure()) {
      return Result.fail(fromRepositoryError(membershipsResult.getError()));
    }

    const sales = salesResult
      .getValue()
      .slice()
      .sort(
        (first, second) =>
          (second.createdAt?.getTime() ?? 0) -
          (first.createdAt?.getTime() ?? 0),
      );

    const today = toBusinessCalendarDate(new Date());
    const currentMembership =
      membershipsResult
        .getValue()
        .filter((membership) => membership.isActive(today))
        .sort(
          (first, second) =>
            second.startDate.getTime() - first.startDate.getTime(),
        )[0] ?? null;

    const planName = await this.findPlanName(currentMembership?.planId);

    const pendingBalance = sales
      .filter((sale) => sale.status !== SaleStatusEnum.CANCELLED)
      .reduce((total, sale) => total + sale.pendingBalance, 0);

    return Result.ok({
      customer: CustomerMapper.toHistoryDTO(customer),
      pendingBalance,
      currentMembership: currentMembership
        ? MembershipMapper.toHistoryDTO(currentMembership, planName)
        : null,
      sales: sales.map((sale) => SaleMapper.toHistoryDTO(sale)),
    });
  }

  /**
   * El nombre del plan es informativo: si el plan no existe o no se puede
   * leer, el historial sigue siendo útil y el frontend muestra su fallback.
   */
  private async findPlanName(planId?: string): Promise<string | null> {
    if (!planId) {
      return null;
    }

    const planResult = await this._membershipPlanRepository.findById(planId);

    if (planResult.isFailure()) {
      return null;
    }

    return planResult.getValue()?.name ?? null;
  }
}
