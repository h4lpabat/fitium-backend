import { CategoryRepository } from 'src/domain/repositories/category.repository';
import { Result } from 'src/shared/result';
import { CreateCategoryOutput } from './dtos/create-category.output';
import { ApplicationError } from 'src/application/errors/application.error';
import { CategoryMapper } from 'src/application/mappers/category.mapper';
import { fromRepositoryError } from 'src/application/errors/error.mapper';

export class FindByIdCategoryUseCase {
  constructor(private readonly _categoryRepository: CategoryRepository) {}

  async execute(
    id: string,
  ): Promise<Result<CreateCategoryOutput, ApplicationError>> {
    const categoryResult = await this._categoryRepository.findById(id);

    if (categoryResult.isFailure()) {
      return Result.fail(fromRepositoryError(categoryResult.getError()));
    }

    if (categoryResult.isSuccess() && categoryResult.getValue() === null) {
      return Result.fail(
        ApplicationError.notFound(
          'Categoria no encontrada',
          'CATEGORY_NOT_FOUND',
        ),
      );
    }

    const category = categoryResult.getValue();

    return Result.ok(CategoryMapper.toResponseDTO(category));
  }
}
