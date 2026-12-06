import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { CreateCategoryUseCase } from 'src/application/use-cases/category/create-category.use-case';
import {
  CreateCategoryRequestDto,
  CreateCategorySchema,
  UpdateCategoryRequestDto,
  UpdateCategorySchema,
} from '../dtos/category/create-category.request';
import { IdParamSchema } from '../dtos/shared/id';
import { UpdateCategoryUseCase } from 'src/application/use-cases/category/update-category.use-case';
import { FindAllCategoriesUseCase } from 'src/application/use-cases/category/find-all-category.use-case';
import { FindByIdCategoryUseCase } from 'src/application/use-cases/category/find-by-id-category.use-case';
import { ZodValidationPipe } from 'nestjs-zod';
import { unwrap } from '../shared/unwrap';
import { ChangeStatusCategoryUseCase } from 'src/application/use-cases/category/change-status-category.use-case';

@Controller('categories')
export class CategoryController {
  constructor(
    private readonly createCategoryUseCase: CreateCategoryUseCase,
    private readonly updateCategoryUseCase: UpdateCategoryUseCase,
    private readonly changeStatusCategoryUseCase: ChangeStatusCategoryUseCase,
    private readonly findAllCategoriesUseCase: FindAllCategoriesUseCase,
    private readonly findByIdCategoryUseCase: FindByIdCategoryUseCase,
  ) {}

  @Post()
  async create(
    @Body(new ZodValidationPipe(CreateCategorySchema))
    request: CreateCategoryRequestDto,
  ) {
    return unwrap(await this.createCategoryUseCase.execute(request));
  }

  @Patch(':id')
  async update(
    @Param('id', new ZodValidationPipe(IdParamSchema)) id: string,
    @Body(new ZodValidationPipe(UpdateCategorySchema))
    request: UpdateCategoryRequestDto,
  ) {
    return unwrap(await this.updateCategoryUseCase.execute(id, request));
  }

  @Patch('/change-status/:id')
  async changeStatus(
    @Param('id', new ZodValidationPipe(IdParamSchema)) id: string,
  ) {
    return unwrap(await this.changeStatusCategoryUseCase.execute(id));
  }

  @Get(':id')
  async findById(
    @Param('id', new ZodValidationPipe(IdParamSchema)) id: string,
  ) {
    return unwrap(await this.findByIdCategoryUseCase.execute(id));
  }

  @Get()
  async findAll() {
    return unwrap(await this.findAllCategoriesUseCase.execute());
  }
}
