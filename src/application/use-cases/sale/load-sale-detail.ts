import { fromRepositoryError } from 'src/application/errors/error.mapper';
import { MembershipMapper } from 'src/application/mappers/membership.mapper';
import { PaymentMapper } from 'src/application/mappers/payment.mapper';
import { SaleItemMapper } from 'src/application/mappers/sale-item.mapper';
import { SaleMapper } from 'src/application/mappers/sale.mapper';
import { UnitOfWorkRepositories } from 'src/application/shared/unit-of-work';
import { SaleItem } from 'src/domain/entities/sale-item.entity';
import { Sale } from 'src/domain/entities/sale.entity';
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
  }: Pick<
    UnitOfWorkRepositories,
    'saleItemRepository' | 'paymentRepository' | 'membershipRepository'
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

  return {
    ...SaleMapper.toSummaryDTO(sale),
    items: lines.map((item) => SaleItemMapper.toResponseDTO(item)),
    payments: paymentsResult
      .getValue()
      .map((payment) => PaymentMapper.toResponseDTO(payment)),
    memberships: membershipsResult
      .getValue()
      .map((membership) => MembershipMapper.toResponseDTO(membership, today)),
  };
}
