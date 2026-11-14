import { Module } from '@nestjs/common';
import { PrismaModule } from 'src/prisma/prisma.module';
import { UnitOfWork } from 'src/application/shared/unit-of-work';
import { CreateProductUseCase } from 'src/application/use-cases/product/create-product.use-case';
import { PrismaProductRepository } from 'src/infrastructure/persistence/prisma/prisma-product.repository';
import { PrismaCategoryRepository } from 'src/infrastructure/persistence/prisma/prisma-category.repository';
import { ProductController } from '../controllers/product.controller';
import { FindAllProductsUseCase } from 'src/application/use-cases/product/find-all-products.use-case';
import { FindByIdProductUseCase } from 'src/application/use-cases/product/find-by-id-product.use-case';
import { FindAllProductsWithCategoryQuery } from 'src/infrastructure/persistence/queries/find-all-products-with-category.query';
import { UpdateProductUseCase } from 'src/application/use-cases/product/update-product.use-case';
import { ChangeStatusProductUseCase } from 'src/application/use-cases/product/change-status-product.use-case';

@Module({
  imports: [PrismaModule],
  providers: [
    {
      provide: PrismaProductRepository,
      useClass: PrismaProductRepository,
    },
    {
      provide: PrismaCategoryRepository,
      useClass: PrismaCategoryRepository,
    },
    {
      provide: FindAllProductsWithCategoryQuery,
      useClass: FindAllProductsWithCategoryQuery,
    },
    {
      provide: CreateProductUseCase,
      useFactory: (
        unitOfWork: UnitOfWork,
        categoryRepository: PrismaCategoryRepository,
      ) => {
        return new CreateProductUseCase(unitOfWork, categoryRepository);
      },
      inject: [UnitOfWork, PrismaCategoryRepository],
    },
    {
      provide: UpdateProductUseCase,
      useFactory: (
        productRepository: PrismaProductRepository,
        categoryRepository: PrismaCategoryRepository,
      ) => {
        return new UpdateProductUseCase(productRepository, categoryRepository);
      },
      inject: [PrismaProductRepository, PrismaCategoryRepository],
    },
    {
      provide: ChangeStatusProductUseCase,
      useFactory: (productRepository: PrismaProductRepository) => {
        return new ChangeStatusProductUseCase(productRepository);
      },
      inject: [PrismaProductRepository],
    },
    {
      provide: FindAllProductsUseCase,
      useFactory: (productQueryService: FindAllProductsWithCategoryQuery) => {
        return new FindAllProductsUseCase(productQueryService);
      },
      inject: [FindAllProductsWithCategoryQuery],
    },
    {
      provide: FindByIdProductUseCase,
      useFactory: (productRepository: PrismaProductRepository) => {
        return new FindByIdProductUseCase(productRepository);
      },
      inject: [PrismaProductRepository],
    },
  ],
  controllers: [ProductController],
  exports: [PrismaProductRepository],
})
export class ProductModule {}
