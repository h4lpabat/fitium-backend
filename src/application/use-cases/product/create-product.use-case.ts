import { ApplicationError } from 'src/application/errors/application.error';
import {
  fromDomainError,
  fromRepositoryError,
} from 'src/application/errors/error.mapper';
import { InventoryErrorCode } from 'src/application/errors/inventory-error-codes';
import { ProductMapper } from 'src/application/mappers/product.mapper';
import { UnitOfWork } from 'src/application/shared/unit-of-work';
import {
  InventoryMovement,
  InventoryMovementTypeEnum,
} from 'src/domain/entities/inventory-movement.entity';
import { Product } from 'src/domain/entities/product.entity';
import { CategoryRepository } from 'src/domain/repositories/category.repository';
import { Result } from 'src/shared/result';
import { CreateProductInput } from './dtos/create-product.input';
import { CreateProductOutput } from './dtos/create-product.output';

/**
 * Alta de producto. Si se indica un stock inicial > 0, el producto se crea
 * con ese stock y en la MISMA transacción se registra un movimiento IN por
 * esa cantidad, de modo que el libro de inventario cuadra desde el inicio.
 */
export class CreateProductUseCase {
  constructor(
    private readonly unitOfWork: UnitOfWork,
    private readonly categoryRepository: CategoryRepository,
  ) {}

  async execute(
    userId: string,
    input: CreateProductInput,
  ): Promise<Result<CreateProductOutput, ApplicationError>> {
    const productResult = Product.create({
      categoryId: input.categoryId,
      name: input.name,
      price: input.price,
      stock: input.stock ?? 0,
    });

    if (productResult.isFailure()) {
      return Result.fail(
        ApplicationError.validation(productResult.getError().message),
      );
    }

    const product = productResult.getValue();

    // La categoría no forma parte de los repositorios del UnitOfWork; se
    // valida antes de abrir la transacción (la FK protege igualmente).
    const categoryResult = await this.categoryRepository.findById(
      product.categoryId,
    );

    if (categoryResult.isFailure()) {
      return Result.fail(
        ApplicationError.infrastructure(categoryResult.getError().message),
      );
    }

    if (categoryResult.getValue() === null) {
      return Result.fail(ApplicationError.notFound('Categoria no encontrada'));
    }

    const transactionResult = await this.unitOfWork.execute(
      async ({
        productRepository,
        inventoryMovementRepository,
        userRepository,
      }) => {
        const saved = await productRepository.create(product);

        if (saved.isFailure()) {
          throw fromRepositoryError(saved.getError());
        }

        const savedProduct = saved.getValue();

        if (savedProduct.stock > 0) {
          const userResult = await userRepository.findById(userId);

          if (userResult.isFailure()) {
            throw fromRepositoryError(userResult.getError());
          }

          const user = userResult.getValue();

          if (user === null) {
            throw ApplicationError.notFound('Usuario no encontrado.');
          }

          const movementResult = InventoryMovement.create({
            productId: savedProduct.id as string,
            userId: user.id as string,
            type: InventoryMovementTypeEnum.IN,
            quantity: savedProduct.stock,
          });

          if (movementResult.isFailure()) {
            throw fromDomainError(movementResult.getError());
          }

          const movementSaved = await inventoryMovementRepository.create(
            movementResult.getValue(),
          );

          if (movementSaved.isFailure()) {
            throw fromRepositoryError(movementSaved.getError());
          }
        }

        return ProductMapper.toResponseDTO(savedProduct);
      },
    );

    if (transactionResult.isFailure()) {
      const error = transactionResult.getError();

      return Result.fail(
        error instanceof ApplicationError
          ? error
          : ApplicationError.internal(
              'No se pudo crear el producto',
              InventoryErrorCode.PRODUCT_CREATE_FAILED,
              error,
            ),
      );
    }

    return Result.ok(transactionResult.getValue());
  }
}
