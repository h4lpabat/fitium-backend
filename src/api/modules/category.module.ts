import { Module } from '@nestjs/common';
import { ChangeStatusCategoryUseCase } from 'src/application/use-cases/category/change-status-category.use-case';
import { CreateCategoryUseCase } from 'src/application/use-cases/category/create-category.use-case';
import { FindAllCategoriesUseCase } from 'src/application/use-cases/category/find-all-category.use-case';
import { FindByIdCategoryUseCase } from 'src/application/use-cases/category/find-by-id-category.use-case';
import { UpdateCategoryUseCase } from 'src/application/use-cases/category/update-category.use-case';
import { PrismaCategoryRepository } from 'src/infrastructure/persistence/prisma/prisma-category.repository';
import { PrismaModule } from 'src/prisma/prisma.module';
import { CategoryController } from '../controllers/category.controller';

@Module({
  imports: [PrismaModule],
  providers: [
    {
      provide: PrismaCategoryRepository,
      useClass: PrismaCategoryRepository,
    },
    {
      provide: CreateCategoryUseCase,
      useFactory: (categoryRepository: PrismaCategoryRepository) => {
        return new CreateCategoryUseCase(categoryRepository);
      },
      inject: [PrismaCategoryRepository],
    },
    {
      provide: UpdateCategoryUseCase,
      useFactory: (categoryRepository: PrismaCategoryRepository) => {
        return new UpdateCategoryUseCase(categoryRepository);
      },
      inject: [PrismaCategoryRepository],
    },
    {
      provide: FindAllCategoriesUseCase,
      useFactory: (categoryRepository: PrismaCategoryRepository) => {
        return new FindAllCategoriesUseCase(categoryRepository);
      },
      inject: [PrismaCategoryRepository],
    },
    {
      provide: FindByIdCategoryUseCase,
      useFactory: (categoryRepository: PrismaCategoryRepository) => {
        return new FindByIdCategoryUseCase(categoryRepository);
      },
      inject: [PrismaCategoryRepository],
    },
    {
      provide: ChangeStatusCategoryUseCase,
      useFactory: (categoryRepository: PrismaCategoryRepository) => {
        return new ChangeStatusCategoryUseCase(categoryRepository);
      },
      inject: [PrismaCategoryRepository],
    },
  ],
  controllers: [CategoryController],
})
export class CategoryModule {}
