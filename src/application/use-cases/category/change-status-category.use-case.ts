import { CategoryRepository } from 'src/domain/repositories/category.repository';
import { Result } from 'src/shared/result';
import { CreateCategoryOutput } from './dtos/create-category.output';
import { ApplicationError } from 'src/application/errors/application.error';
import { CategoryMapper } from 'src/application/mappers/category.mapper';
import {
  fromDomainError,
  fromRepositoryError,
} from 'src/application/errors/error.mapper';

export class ChangeStatusCategoryUseCase {
  constructor(private readonly _categoryRepository: CategoryRepository) {}

  async execute(
    id: string,
  ): Promise<Result<CreateCategoryOutput, ApplicationError>> {
    const categoryResult = await this._categoryRepository.findById(id);

    if (categoryResult.isFailure()) {
      return Result.fail(fromRepositoryError(categoryResult.getError()));
    }

    const category = categoryResult.getValue();

    if (!category) {
      return Result.fail(ApplicationError.notFound('La categoria no existe'));
    }

    const statusResult = category.isActive
      ? category.deactivate()
      : category.activate();

    if (statusResult.isFailure()) {
      return Result.fail(fromDomainError(statusResult.getError()));
    }

    const updatedCategory = statusResult.getValue();

    const saveCategory = await this._categoryRepository.update(updatedCategory);

    if (saveCategory.isFailure()) {
      return Result.fail(fromRepositoryError(saveCategory.getError()));
    }

    return Result.ok(CategoryMapper.toResponseDTO(saveCategory.getValue()));
  }
}
