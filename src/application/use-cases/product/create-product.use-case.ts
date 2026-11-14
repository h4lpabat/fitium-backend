import { ApplicationError } from 'src/application/errors/application.error';
import { ProductMapper } from 'src/application/mappers/product.mapper';
import { Product } from 'src/domain/entities/product.entity';
import { CategoryRepository } from 'src/domain/repositories/category.repository';
import { ProductRepository } from 'src/domain/repositories/product.repository';
import { Result } from 'src/shared/result';
import { CreateProductInput } from './dtos/create-product.input';
import { CreateProductOutput } from './dtos/create-product.output';

export class CreateProductUseCase {
  constructor(
    private readonly productRepository: ProductRepository,
    private readonly categoryRepository: CategoryRepository,
  ) {}

  async execute(
    input: CreateProductInput,
  ): Promise<Result<CreateProductOutput, ApplicationError>> {
    const productResult = Product.create({
      categoryId: input.categoryId,
      name: input.name,
      price: input.price,
      stock: input.stock,
    });

    if (productResult.isFailure()) {
      return Result.fail(
        ApplicationError.validation(productResult.getError().message),
      );
    }

    const product = productResult.getValue();

    const categoryResult = await this.categoryRepository.findById(
      product.categoryId,
    );

    if (categoryResult.isFailure()) {
      return Result.fail(
        ApplicationError.infrastructure(categoryResult.getError().message),
      );
    }

    const category = categoryResult.getValue();

    if (category === null) {
      return Result.fail(ApplicationError.notFound('Categoria no encontrada'));
    }

    const saved = await this.productRepository.create(product);

    if (saved.isFailure()) {
      return Result.fail(
        ApplicationError.infrastructure(saved.getError().message),
      );
    }

    return Result.ok(ProductMapper.toResponseDTO(saved.getValue()));
  }
}
