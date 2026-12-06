import { CategoryRepository } from 'src/domain/repositories/category.repository';
import { CreateCategoryInput } from './dtos/create-category.input';
import { Result } from 'src/shared/result';
import { CreateCategoryOutput } from './dtos/create-category.output';
import { ApplicationError } from 'src/application/errors/application.error';
import { Category } from 'src/domain/entities/category.entity';
import { CategoryMapper } from 'src/application/mappers/category.mapper';
import {
  fromDomainError,
  fromRepositoryError,
} from 'src/application/errors/error.mapper';

export class CreateCategoryUseCase {
  constructor(private readonly _categoryRepository: CategoryRepository) {}

  async execute(
    input: CreateCategoryInput,
  ): Promise<Result<CreateCategoryOutput, ApplicationError>> {
    const categoryDomain = Category.create({ name: input.name });

    if (categoryDomain.isFailure()) {
      return Result.fail(fromDomainError(categoryDomain.getError()));
    }

    const category = await this._categoryRepository.create(
      categoryDomain.getValue(),
    );

    if (category.isFailure()) {
      return Result.fail(fromRepositoryError(category.getError()));
    }

    return Result.ok(CategoryMapper.toResponseDTO(category.getValue()));
  }
}
