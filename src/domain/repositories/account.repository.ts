import { Result } from 'src/shared/result';
import { Account } from '../entities/account.entity';
import { RepositoryError } from '../errors/repository.error';

export interface AccountRepository {
  create(account: Account): Promise<Result<Account, RepositoryError>>;
  findById(id: string): Promise<Result<Account, RepositoryError>>;
  findByMemberId(memberId: string): Promise<Result<Account, RepositoryError>>;
}
