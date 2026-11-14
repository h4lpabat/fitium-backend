import { Product } from 'src/domain/entities/product.entity';
import { CreateProductOutput } from '../use-cases/product/dtos/create-product.output';

export class ProductMapper {
  static toResponseDTO(product: Product): CreateProductOutput {
    if (!product.isPersisted()) {
      throw new Error('El producto no esta registrado');
    }

    return {
      id: product.id as string,
      name: product.name,
      categoryId: product.categoryId,
      price: product.price,
      stock: product.stock,
      isActive: product.isActive,
    };
  }
}
