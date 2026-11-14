import { ApplicationError } from 'src/application/errors/application.error';
import { fromRepositoryError } from 'src/application/errors/error.mapper';
import { InventoryErrorCode } from 'src/application/errors/inventory-error-codes';
import { RepositoryError } from 'src/domain/errors/repository.error';
import { ProductRepository } from 'src/domain/repositories/product.repository';

/**
 * Aplica un delta con signo al stock de un producto usando las operaciones
 * atómicas del repositorio (positivo suma, negativo resta).
 *
 * Pensado para ejecutarse DENTRO de `UnitOfWork.execute`: ante cualquier fallo
 * LANZA un `ApplicationError`, de modo que la transacción hace rollback (el
 * UnitOfWork solo revierte si el callback lanza).
 */
export async function applyStockDelta(
  productRepository: ProductRepository,
  productId: string,
  delta: number,
): Promise<void> {
  if (!Number.isInteger(delta) || delta === 0) {
    throw ApplicationError.validation(
      'La cantidad debe ser un número entero distinto de cero',
    );
  }

  const result =
    delta > 0
      ? await productRepository.increaseStock(productId, delta)
      : await productRepository.decreaseStock(productId, -delta);

  if (result.isFailure()) {
    throw toStockApplicationError(result.getError());
  }
}

export function toStockApplicationError(
  error: RepositoryError,
): ApplicationError {
  if (error.code === 'INSUFFICIENT_STOCK') {
    return ApplicationError.conflict(
      'Stock insuficiente: el movimiento dejaría el stock en negativo.',
      InventoryErrorCode.INSUFFICIENT_STOCK,
    );
  }

  if (error.code === 'NOT_FOUND') {
    return ApplicationError.notFound('Producto no encontrado.');
  }

  return fromRepositoryError(error);
}
