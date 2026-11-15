import { Result } from 'src/shared/result';
import { SaleItem } from '../entities/sale-item.entity';
import { RepositoryError } from '../errors/repository.error';

/**
 * Repositorio de SOLO LECTURA de las líneas de venta. Las líneas se crean
 * únicamente dentro de `SaleRepository.register` (create anidado con la
 * cabecera de la venta), por eso aquí no hay `create`/`update`/`delete`.
 */
export interface SaleItemRepository {
  findById(id: string): Promise<Result<SaleItem | null, RepositoryError>>;

  /** Líneas de una venta en el orden en que se registraron. */
  findBySaleId(saleId: string): Promise<Result<SaleItem[], RepositoryError>>;
}
