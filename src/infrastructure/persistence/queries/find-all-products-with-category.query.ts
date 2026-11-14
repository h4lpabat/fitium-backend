import { DetailProductOutput } from 'src/application/use-cases/product/dtos/detail-product.output';
import { PrismaService } from 'src/prisma/prisma.service';
import { Result } from 'src/shared/result';
import {
  RepositoryError,
  RepositoryErrorMeta,
} from 'src/domain/errors/repository.error';
import { Injectable } from '@nestjs/common';
import { mapPrismaError } from '../prisma/prisma-error.mapper';
import { PRODUCT_ENTITY } from 'src/shared/constants';

@Injectable()
export class FindAllProductsWithCategoryQuery {
  constructor(private readonly prismaService: PrismaService) {}

  async execute(): Promise<Result<DetailProductOutput[], RepositoryError>> {
    try {
      const records = await this.prismaService.product.findMany({
        select: {
          id: true,
          name: true,
          price: true,
          stock: true,
          isActive: true,
          category: {
            select: {
              id: true,
              name: true,
            },
          },
        },
      });

      const products: DetailProductOutput[] = records.map((record) => {
        return {
          id: record.id,
          name: record.name,
          price: Number(record.price),
          stock: record.stock,
          isActive: record.isActive,
          category: {
            id: record.category.id,
            name: record.category.name,
          },
        };
      });

      return Result.ok(products);
    } catch (error) {
      return this.failure(error, 'Error obteniendo los productos', {
        entity: PRODUCT_ENTITY,
        operation: 'read',
      });
    }
  }

  private failure<T>(
    error: unknown,
    fallback: string,
    meta: RepositoryErrorMeta,
  ): Result<T, RepositoryError> {
    return Result.fail(mapPrismaError(error, fallback, meta));
  }
}
