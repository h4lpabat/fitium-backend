import { RepositoryError } from 'src/domain/errors/repository.error';
import { PageRequest } from 'src/domain/repositories/pagination';
import { Result } from 'src/shared/result';

const MAX_PAGE_SIZE = 100;
const MAX_PAGE = 1_000_000;

/**
 * Traduce una página (`page` >= 1, `pageSize` 1..100, enteros) a `skip`/`take`
 * de Prisma. Valida antes de consultar: un valor fuera de rango no debe
 * convertirse en una consulta sin límite ni en un error de la BD.
 */
export function toPageArgs(
  page: PageRequest,
  entity: string,
): Result<{ skip: number; take: number }, RepositoryError> {
  const valid =
    Number.isInteger(page?.page) &&
    page.page >= 1 &&
    page.page <= MAX_PAGE &&
    Number.isInteger(page?.pageSize) &&
    page.pageSize >= 1 &&
    page.pageSize <= MAX_PAGE_SIZE;

  if (!valid) {
    return Result.fail(
      RepositoryError.validation('La página solicitada no es válida', {
        meta: { entity, field: 'page', operation: 'read' },
      }),
    );
  }

  return Result.ok({
    skip: (page.page - 1) * page.pageSize,
    take: page.pageSize,
  });
}
