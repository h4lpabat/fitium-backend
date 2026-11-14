import { Result } from 'src/shared/result';
import { Category } from '../entities/category.entity';
import { RepositoryError } from '../errors/repository.error';

export interface CategoryRepository {
  create(category: Category): Promise<Result<Category, RepositoryError>>;
  update(category: Category): Promise<Result<Category, RepositoryError>>;
  findAll(): Promise<Result<Category[], RepositoryError>>;
  findById(id: string): Promise<Result<Category | null, RepositoryError>>;
}
