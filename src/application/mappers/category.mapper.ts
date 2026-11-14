import { Category } from 'src/domain/entities/category.entity';
import { CreateCategoryOutput } from '../use-cases/category/dtos/create-category.output';

export class CategoryMapper {
  static toResponseDTO(category: Category): CreateCategoryOutput {
    if (!category.isPersisted()) {
      throw new Error('La categoria no está persistida');
    }

    return {
      id: category.id as string,
      name: category.name,
      status: category.isActive,
    };
  }
}
