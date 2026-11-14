import { Result } from 'src/shared/result';
import { RepositoryError } from '../errors/repository.error';
import { User } from '../entities/user.entity';

export interface UserRepository {
  create(user: User): Promise<Result<User, RepositoryError>>;
  update(user: User): Promise<Result<User, RepositoryError>>;
  updateStatus(user: User): Promise<Result<User, RepositoryError>>;
  findAll(): Promise<Result<User[], RepositoryError>>;
  findById(userId: string): Promise<Result<User | null, RepositoryError>>;
  findByEmail(email: string): Promise<Result<User | null, RepositoryError>>;
}
