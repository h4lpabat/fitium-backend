import { Result } from 'src/shared/result';
import { RepositoryError } from '../errors/repository.error';
import { CashRegister } from '../entities/cash-register.entity';

export interface CashRegisterRepository {
  create(
    cashRegister: CashRegister,
  ): Promise<Result<CashRegister, RepositoryError>>;
  update(
    cashRegister: CashRegister,
  ): Promise<Result<CashRegister, RepositoryError>>;
  close(
    cashRegister: CashRegister,
  ): Promise<Result<CashRegister, RepositoryError>>;
  findAll(): Promise<Result<CashRegister[], RepositoryError>>;
  findById(
    cashRegisterId: string,
  ): Promise<Result<CashRegister | null, RepositoryError>>;
  findOpen(): Promise<Result<CashRegister | null, RepositoryError>>;
}
