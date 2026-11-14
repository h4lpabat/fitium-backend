import { fromRepositoryError } from 'src/application/errors/error.mapper';
import { FindByIdProductUseCase } from 'src/application/use-cases/product/find-by-id-product.use-case';
import { toHttp } from 'src/api/interceptors/to-http.testspec';
import { Prisma } from 'src/generated/prisma/client';
import { PrismaService } from 'src/prisma/prisma.service';
import { PrismaCustomerRepository } from './prisma-customer.repository';
import { PrismaProductRepository } from './prisma-product.repository';

const PRODUCT_ID = '11111111-1111-4111-8111-111111111111';
const CATEGORY_ID = '33333333-3333-4333-8333-333333333333';

function productRepository(findUnique: jest.Mock) {
  const prisma = { product: { findUnique } } as unknown as PrismaService;
  return new PrismaProductRepository(prisma);
}

describe('Repositorios Prisma: id inválido vs. fila corrupta (I-10)', () => {
  it('id que no es UUID → VALIDATION → 400 (sin tocar la BD)', async () => {
    const findUnique = jest.fn();
    const repository = productRepository(findUnique);

    const result = await repository.findById('no-es-un-uuid');

    expect(findUnique).not.toHaveBeenCalled();
    expect(result.getError().code).toBe('VALIDATION');
    expect(toHttp(fromRepositoryError(result.getError())).status).toBe(400);
  });

  it('id que no es UUID a través del caso de uso → 400, no 503', async () => {
    const useCase = new FindByIdProductUseCase(productRepository(jest.fn()));

    const result = await useCase.execute('no-es-un-uuid');

    const http = toHttp(result.getError());
    expect(http.status).toBe(400);
    expect(http.body.code).toBe('VALIDATION');
  });

  it('fila persistida que no se puede mapear → UNKNOWN → 500', async () => {
    const corruptPrice = {
      valueOf(): number {
        throw new Error('Decimal corrupto');
      },
    };
    const repository = productRepository(
      jest.fn().mockResolvedValue({
        id: PRODUCT_ID,
        categoryId: CATEGORY_ID,
        name: 'Proteina',
        price: corruptPrice,
        stock: 1,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
    );

    const result = await repository.findById(PRODUCT_ID);

    const error = result.getError();
    expect(error.code).toBe('UNKNOWN');
    expect(error.cause).toBeInstanceOf(Error);

    const http = toHttp(fromRepositoryError(error));
    expect(http.status).toBe(500);
    expect(http.body.code).toBe('UNKNOWN');
  });

  it('BD no disponible en un caso de uso → INFRASTRUCTURE → 503', async () => {
    const down = new Prisma.PrismaClientInitializationError(
      "Can't reach database server",
      'test',
      'P1001',
    );
    const useCase = new FindByIdProductUseCase(
      productRepository(jest.fn().mockRejectedValue(down)),
    );

    const result = await useCase.execute(PRODUCT_ID);

    const error = result.getError();
    expect(error.kind).toBe('INFRASTRUCTURE');
    expect(toHttp(error).status).toBe(503);
  });

  it('PrismaCustomerRepository: fila corrupta también es UNKNOWN', async () => {
    const prisma = {
      customer: {
        findUnique: jest.fn().mockResolvedValue({
          id: PRODUCT_ID,
          firstName: 'Ana',
          lastName: 'Pérez',
          email: null,
          phone: null,
          isActive: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        }),
      },
    } as unknown as PrismaService;
    const repository = new PrismaCustomerRepository(prisma);
    jest
      .spyOn(repository as unknown as { toDomain: () => never }, 'toDomain')
      .mockImplementation(() => {
        throw new Error('fila inconsistente');
      });

    const result = await repository.findById(PRODUCT_ID);

    expect(result.getError().code).toBe('UNKNOWN');
  });
});
