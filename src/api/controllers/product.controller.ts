import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import {} from '../dtos/category/create-category.request';
import { ZodValidationPipe } from 'nestjs-zod';
import { unwrap } from '../shared/unwrap';
import { CreateProductUseCase } from 'src/application/use-cases/product/create-product.use-case';
import {
  CreateProductRequestDto,
  CreateProductSchema,
  UpdateProductRequestDto,
  UpdateProductSchema,
} from '../dtos/product/create-product.request';
import { FindAllProductsUseCase } from 'src/application/use-cases/product/find-all-products.use-case';
import { FindByIdProductUseCase } from 'src/application/use-cases/product/find-by-id-product.use-case';
import { UpdateProductUseCase } from 'src/application/use-cases/product/update-product.use-case';
import { ChangeStatusProductUseCase } from 'src/application/use-cases/product/change-status-product.use-case';
import { CurrentUser } from '../decorators/current-user.decorator';
import { IdParamSchema } from '../dtos/shared/id';

@Controller('products')
export class ProductController {
  constructor(
    private readonly createProductUseCase: CreateProductUseCase,
    private readonly updateProductUseCase: UpdateProductUseCase,
    private readonly changeStatusProductUseCase: ChangeStatusProductUseCase,
    private readonly findAllProductsUseCase: FindAllProductsUseCase,
    private readonly findByIdProductUseCase: FindByIdProductUseCase,
  ) {}

  @Post()
  async create(
    @CurrentUser('sub') userId: string,
    @Body(new ZodValidationPipe(CreateProductSchema))
    request: CreateProductRequestDto,
  ) {
    return unwrap(await this.createProductUseCase.execute(userId, request));
  }

  @Patch('change-status/:id')
  async changeStatus(
    @Param('id', new ZodValidationPipe(IdParamSchema)) id: string,
  ) {
    return unwrap(await this.changeStatusProductUseCase.execute(id));
  }

  @Patch(':id')
  async update(
    @Param('id', new ZodValidationPipe(IdParamSchema)) id: string,
    @Body(new ZodValidationPipe(UpdateProductSchema))
    request: UpdateProductRequestDto,
  ) {
    return unwrap(await this.updateProductUseCase.execute(id, request));
  }

  @Get()
  async findAll() {
    return unwrap(await this.findAllProductsUseCase.execute());
  }

  @Get(':id')
  async findById(
    @Param('id', new ZodValidationPipe(IdParamSchema)) id: string,
  ) {
    return unwrap(await this.findByIdProductUseCase.execute(id));
  }
}
