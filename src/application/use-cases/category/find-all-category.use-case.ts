import { CategoryRepository } from 'src/domain/repositories/category.repository';
import { Result } from 'src/shared/result';
import { CreateCategoryOutput } from './dtos/create-category.output';
import { ApplicationError } from 'src/application/errors/application.error';
import { CategoryMapper } from 'src/application/mappers/category.mapper';
import { fromRepositoryError } from 'src/application/errors/error.mapper';

export class FindAllCategoriesUseCase {
  constructor(private readonly _categoryRepository: CategoryRepository) {}

  async execute(): Promise<Result<CreateCategoryOutput[], ApplicationError>> {
    const categoriesResult = await this._categoryRepository.findAll();

    if (categoriesResult.isFailure()) {
      return Result.fail(fromRepositoryError(categoriesResult.getError()));
    }

    const categories = categoriesResult.getValue();

    return Result.ok(
      categories.map((category) => CategoryMapper.toResponseDTO(category)),
    );
  }
}
