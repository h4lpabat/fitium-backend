import { fromRepositoryError } from 'src/application/errors/error.mapper';
import { MembershipMapper } from 'src/application/mappers/membership.mapper';
import { PaymentMapper } from 'src/application/mappers/payment.mapper';
import { SaleItemMapper } from 'src/application/mappers/sale-item.mapper';
import { SaleMapper } from 'src/application/mappers/sale.mapper';
import { UnitOfWorkRepositories } from 'src/application/shared/unit-of-work';
import { SaleItem } from 'src/domain/entities/sale-item.entity';
import { Sale } from 'src/domain/entities/sale.entity';
import { UserRepository } from 'src/domain/repositories/user.repository';
import { SaleDetailOutput } from './dtos/sale.output';

/**
 * Venta completa (forma de `GET /sales/:id`): cabecera + líneas + pagos +
 * membresías creadas por la venta. Pensado para ejecutarse DENTRO de
 * `UnitOfWork.execute`: ante un fallo de repositorio LANZA.
 *
 * `items` permite reutilizar líneas ya leídas en la misma transacción.
 */
export async function loadSaleDetail(
  {
    saleItemRepository,
    paymentRepository,
    membershipRepository,
    cashRegisterRepository,
    userRepository,
  }: Pick<
    UnitOfWorkRepositories,
    | 'saleItemRepository'
    | 'paymentRepository'
    | 'membershipRepository'
    | 'cashRegisterRepository'
    | 'userRepository'
  >,
  sale: Sale,
  today: Date,
  items?: SaleItem[],
): Promise<SaleDetailOutput> {
  const saleId = sale.id as string;

  let lines = items;
  if (lines === undefined) {
    const itemsResult = await saleItemRepository.findBySaleId(saleId);
    if (itemsResult.isFailure()) {
      throw fromRepositoryError(itemsResult.getError());
    }
    lines = itemsResult.getValue();
  }

  const paymentsResult = await paymentRepository.findBySaleId(saleId);
  if (paymentsResult.isFailure()) {
    throw fromRepositoryError(paymentsResult.getError());
  }

  const membershipsResult = await membershipRepository.findAll({ saleId });
  if (membershipsResult.isFailure()) {
    throw fromRepositoryError(membershipsResult.getError());
  }

  const registerResult = await cashRegisterRepository.findById(
    sale.cashRegisterId,
  );
  if (registerResult.isFailure()) {
    throw fromRepositoryError(registerResult.getError());
  }
  const cashRegister = registerResult.getValue();
  if (cashRegister === null) {
    // The foreign key guarantees the register: this is corrupted data.
    throw new Error(`Sale ${saleId} points to a missing cash register`);
  }

  const userName = await findUserName(userRepository, sale.userId);
  const cancelledByName =
    sale.cancelledById === null
      ? null
      : await findUserName(userRepository, sale.cancelledById);

  return {
    ...SaleMapper.toSummaryDTO(sale),
    cashRegisterNumber: cashRegister.registerNumber as number,
    userName,
    cancelledByName,
    items: lines.map((item) => SaleItemMapper.toResponseDTO(item)),
    payments: paymentsResult
      .getValue()
      .map((payment) => PaymentMapper.toResponseDTO(payment)),
    memberships: membershipsResult
      .getValue()
      .map((membership) => MembershipMapper.toResponseDTO(membership, today)),
  };
}

async function findUserName(
  userRepository: UserRepository,
  userId: string,
): Promise<string> {
  const userResult = await userRepository.findById(userId);
  if (userResult.isFailure()) {
    throw fromRepositoryError(userResult.getError());
  }
  const user = userResult.getValue();
  if (user === null) {
    // The foreign key guarantees the user: this is corrupted data.
    throw new Error(`User ${userId} of a sale is missing`);
  }

  return user.name;
}
