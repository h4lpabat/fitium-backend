import { Result } from 'src/shared/result';
import { PaymentTypeEnum, Sale } from '../entities/sale.entity';
import { RepositoryError } from '../errors/repository.error';

export interface SaleFilters {
  cashRegisterId?: string;
  customerId?: string;
  type?: PaymentTypeEnum;
  startDate?: Date;
  endDate?: Date;
}

export interface SaleRepository {
  create(sale: Sale): Promise<Result<Sale, RepositoryError>>;
  update(sale: Sale): Promise<Result<Sale, RepositoryError>>;
  findById(saleId: string): Promise<Result<Sale | null, RepositoryError>>;
  findAll(filters?: SaleFilters): Promise<Result<Sale[], RepositoryError>>;
}
