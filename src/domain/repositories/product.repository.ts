import { Result } from 'src/shared/result';
import { Product } from '../entities/product.entity';
import { RepositoryError } from '../errors/repository.error';

export interface ProductRepository {
  /** Persiste un producto nuevo, incluido su stock inicial. */
  create(product: Product): Promise<Result<Product, RepositoryError>>;

  /**
   * Actualiza solo los datos descriptivos (`name`, `price`, `categoryId`).
   * NUNCA escribe `stock`: el stock solo cambia mediante `increaseStock` /
   * `decreaseStock`, acompañados de un movimiento de inventario.
   */
  update(product: Product): Promise<Result<Product, RepositoryError>>;

  changeStatus(product: Product): Promise<Result<Product, RepositoryError>>;
  findAll(): Promise<Result<Product[], RepositoryError>>;
  findById(id: string): Promise<Result<Product | null, RepositoryError>>;

  /**
   * Lee el producto BLOQUEANDO su fila hasta el fin de la transacción
   * (`SELECT ... FOR NO KEY UPDATE`). Solo tiene sentido dentro de
   * `UnitOfWork.execute`; fuera de una transacción el bloqueo se libera al
   * terminar la sentencia.
   *
   * Mientras dure la transacción, ninguna otra puede cambiar el stock de ese
   * producto (ventas, entradas, ajustes esperan), así que el stock devuelto es
   * exacto para calcular un delta. Devuelve `null` si no existe.
   */
  findByIdForUpdate(
    id: string,
  ): Promise<Result<Product | null, RepositoryError>>;

  /**
   * Suma `quantity` unidades al stock de forma atómica
   * (`UPDATE products SET stock = stock + $n WHERE id = $id`).
   *
   * - `quantity` debe ser un entero > 0; en otro caso devuelve `VALIDATION`.
   * - Si el producto no existe devuelve `NOT_FOUND`.
   */
  increaseStock(
    productId: string,
    quantity: number,
  ): Promise<Result<void, RepositoryError>>;

  /**
   * Resta `quantity` unidades del stock de forma atómica y condicionada
   * (`UPDATE products SET stock = stock - $n WHERE id = $id AND stock >= $n`).
   *
   * - `quantity` debe ser un entero > 0; en otro caso devuelve `VALIDATION`.
   * - Si no se actualizó ninguna fila devuelve `INSUFFICIENT_STOCK`.
   *   Esto ocurre tanto si no hay stock suficiente como si el producto NO
   *   existe: el llamador debe comprobar la existencia (`findById`) antes.
   */
  decreaseStock(
    productId: string,
    quantity: number,
  ): Promise<Result<void, RepositoryError>>;
}
