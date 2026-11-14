import { CategoryRepository } from 'src/domain/repositories/category.repository';
import { CreateCategoryInput } from './dtos/create-category.input';
import { Result } from 'src/shared/result';
import { CreateCategoryOutput } from './dtos/create-category.output';
import { ApplicationError } from 'src/application/errors/application.error';
import { CategoryMapper } from 'src/application/mappers/category.mapper';
import {
  fromDomainError,
  fromRepositoryError,
} from 'src/application/errors/error.mapper';

export class UpdateCategoryUseCase {
  constructor(private readonly _categoryRepository: CategoryRepository) {}

  async execute(
    id: string,
    input: CreateCategoryInput,
  ): Promise<Result<CreateCategoryOutput, ApplicationError>> {
    const categoryResult = await this._categoryRepository.findById(id);

    if (categoryResult.isFailure()) {
      return Result.fail(fromRepositoryError(categoryResult.getError()));
    }

    const category = categoryResult.getValue();

    let updatedCategory = category;

    const nameResult = updatedCategory.changeName(input.name);

    if (nameResult.isFailure()) {
      return Result.fail(fromDomainError(nameResult.getError()));
    }
    updatedCategory = nameResult.getValue();

    const saveCategory = await this._categoryRepository.update(updatedCategory);

    if (saveCategory.isFailure()) {
      return Result.fail(fromRepositoryError(saveCategory.getError()));
    }

    return Result.ok(CategoryMapper.toResponseDTO(saveCategory.getValue()));
  }
}
