import { Result } from 'src/shared/result';
import { Product } from '../entities/product.entity';
import { RepositoryError } from '../errors/repository.error';

export interface ProductRepository {
  create(product: Product): Promise<Result<Product, RepositoryError>>;
  update(product: Product): Promise<Result<Product, RepositoryError>>;
  changeStatus(product: Product): Promise<Result<Product, RepositoryError>>;
  findAll(): Promise<Result<Product[], RepositoryError>>;
  findById(id: string): Promise<Result<Product | null, RepositoryError>>;
}
