import { toHttp } from 'src/api/interceptors/to-http.testspec';
import { ChangeStatusCustomerUseCase } from 'src/application/use-cases/customer/change-status-customer.use-case';
import { CreateCustomerUseCase } from 'src/application/use-cases/customer/create-customer.use-case';
import { FindAllCustomersUseCase } from 'src/application/use-cases/customer/find-all-customers.use-case';
import { FindByIdCustomerUseCase } from 'src/application/use-cases/customer/find-by-id-customer.use-case';
import { UpdateCustomerUseCase } from 'src/application/use-cases/customer/update-customer.use-case';
import { Customer } from 'src/domain/entities/customer.entity';
import { RepositoryError } from 'src/domain/errors/repository.error';
import { CustomerRepository } from 'src/domain/repositories/customer.repository';
import { Result } from 'src/shared/result';
import { CustomerController } from './customer.controller';

const CUSTOMER_ID = '55555555-5555-4555-8555-555555555555';

function persisted(email: string | null): Customer {
  return Customer.fromPersistence({
    id: CUSTOMER_ID,
    firstName: 'Ana',
    lastName: 'Pérez',
    email,
    phone: null,
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
}

function setup(repo: Partial<Record<keyof CustomerRepository, jest.Mock>>) {
  const repository = {
    findByEmail: jest.fn(async () =>
      Result.ok<Customer | null, RepositoryError>(null),
    ),
    findByPhone: jest.fn(async () =>
      Result.ok<Customer | null, RepositoryError>(null),
    ),
    create: jest.fn(async (c: Customer) =>
      Result.ok<Customer, RepositoryError>(persisted(c.email)),
    ),
    findById: jest.fn(),
    findAll: jest.fn(),
    update: jest.fn(),
    updateStatus: jest.fn(),
    ...repo,
  } as unknown as CustomerRepository;

  return new CustomerController(
    new CreateCustomerUseCase(repository),
    new UpdateCustomerUseCase(repository),
    new ChangeStatusCustomerUseCase(repository),
    new FindAllCustomersUseCase(repository),
    new FindByIdCustomerUseCase(repository),
  );
}

async function httpOf(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return toHttp(error);
  }
  throw new Error('se esperaba un error');
}

const request = { firstName: 'Ana', lastName: 'Pérez', email: 'ana@x.com' };

describe('CustomerController: status HTTP (I-10)', () => {
  it('email duplicado (pre-chequeo) → 409, no 400', async () => {
    const controller = setup({
      findByEmail: jest.fn(async () =>
        Result.ok<Customer | null, RepositoryError>(persisted('ana@x.com')),
      ),
    });

    const http = await httpOf(controller.create(request));

    expect(http.status).toBe(409);
    expect(http.body.code).toBe('CONFLICT');
  });

  it('email duplicado por carrera (P2002 en create) → 409', async () => {
    const controller = setup({
      create: jest.fn(async () =>
        Result.fail<Customer, RepositoryError>(RepositoryError.duplicate()),
      ),
    });

    const http = await httpOf(controller.create(request));

    expect(http.status).toBe(409);
    expect(http.body.code).toBe('DUPLICATE');
  });

  it('BD no disponible al buscar el email → 503, no 400', async () => {
    const controller = setup({
      findByEmail: jest.fn(async () =>
        Result.fail<Customer | null, RepositoryError>(
          RepositoryError.unavailable(),
        ),
      ),
    });

    const http = await httpOf(controller.create(request));

    expect(http.status).toBe(503);
    expect(http.body.code).toBe('UNAVAILABLE');
  });

  it('cliente inexistente → 404', async () => {
    const controller = setup({
      findById: jest.fn(async () =>
        Result.ok<Customer | null, RepositoryError>(null),
      ),
    });

    const http = await httpOf(controller.findById(CUSTOMER_ID));

    expect(http.status).toBe(404);
    expect(http.body.code).toBe('NOT_FOUND');
  });

  it('datos de dominio inválidos → 400 VALIDATION', async () => {
    const controller = setup({});

    const http = await httpOf(controller.create({ ...request, firstName: '' }));

    expect(http.status).toBe(400);
    expect(http.body.code).toBe('VALIDATION');
  });

  it('éxito: devuelve el cliente sin envolver', async () => {
    const controller = setup({});

    const result = await controller.create(request);

    expect(result).toMatchObject({ id: CUSTOMER_ID });
  });
});
