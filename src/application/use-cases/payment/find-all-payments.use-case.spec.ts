import {
  UnitOfWork,
  UnitOfWorkRepositories,
} from 'src/application/shared/unit-of-work';
import { Payment } from 'src/domain/entities/payment.entity';
import { PaymentMethodEnum } from 'src/domain/entities/sale.entity';
import { RepositoryError } from 'src/domain/errors/repository.error';
import { Result } from 'src/shared/result';
import { FindAllPaymentsUseCase } from './find-all-payments.use-case';

const SALE_ID = '77777777-7777-4777-8777-777777777777';
const CASH_ID = '55555555-5555-4555-8555-555555555555';
const NOW = new Date('2026-12-26T15:00:00.000Z');

class FakeUnitOfWork extends UnitOfWork {
  constructor(private readonly repos: UnitOfWorkRepositories) {
    super();
  }

  async execute<T>(
    work: (repos: UnitOfWorkRepositories) => Promise<T>,
  ): Promise<Result<T, Error>> {
    try {
      return Result.ok(await work(this.repos));
    } catch (error) {
      return Result.fail(error as Error);
    }
  }
}

function setup(saleNumbers: Map<string, number>) {
  const payment = Payment.fromPersistence({
    id: '99999999-9999-4999-8999-999999999991',
    saleId: SALE_ID,
    cashRegisterId: CASH_ID,
    userId: '22222222-2222-4222-8222-222222222222',
    amount: 30_000,
    method: PaymentMethodEnum.CASH,
    createdAt: NOW,
    updatedAt: NOW,
  });
  const findSaleNumbers = jest.fn(async () =>
    Result.ok<Map<string, number>, RepositoryError>(saleNumbers),
  );
  const useCase = new FindAllPaymentsUseCase(
    new FakeUnitOfWork({
      paymentRepository: {
        findAll: jest.fn(async () =>
          Result.ok<Payment[], RepositoryError>([payment]),
        ),
      },
      saleRepository: { findSaleNumbers },
    } as unknown as UnitOfWorkRepositories),
  );
  return { useCase, findSaleNumbers };
}

describe('FindAllPaymentsUseCase', () => {
  it('returns each payment with the number of its sale', async () => {
    const { useCase, findSaleNumbers } = setup(new Map([[SALE_ID, 45]]));

    const result = await useCase.execute({ cashRegisterId: CASH_ID });

    expect(findSaleNumbers).toHaveBeenCalledWith([SALE_ID]);
    expect(result.getValue()).toEqual([
      expect.objectContaining({ saleId: SALE_ID, saleNumber: 45 }),
    ]);
  });

  it('fails as a technical error when the sale of a payment is missing', async () => {
    const { useCase } = setup(new Map());

    const result = await useCase.execute();

    expect(result.getError().kind).toBe('INTERNAL');
  });
});
