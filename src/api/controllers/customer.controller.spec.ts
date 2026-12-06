import { toHttp } from 'src/api/interceptors/to-http.testspec';
import { ApplicationError } from 'src/application/errors/application.error';
import { ChangeStatusCustomerUseCase } from 'src/application/use-cases/customer/change-status-customer.use-case';
import { CreateCustomerUseCase } from 'src/application/use-cases/customer/create-customer.use-case';
import { FindAllCustomersUseCase } from 'src/application/use-cases/customer/find-all-customers.use-case';
import { FindByIdCustomerUseCase } from 'src/application/use-cases/customer/find-by-id-customer.use-case';
import { GetCustomerHistoryUseCase } from 'src/application/use-cases/customer/get-customer-history.use-case';
import { UpdateCustomerUseCase } from 'src/application/use-cases/customer/update-customer.use-case';
import { Customer } from 'src/domain/entities/customer.entity';
import { RepositoryError } from 'src/domain/errors/repository.error';
import { CustomerRepository } from 'src/domain/repositories/customer.repository';
import { Result } from 'src/shared/result';
import { CustomerController } from './customer.controller';

const CUSTOMER_ID = '11111111-1111-4111-8111-111111111111';

function buildController() {
  const useCases = {
    create: { execute: jest.fn() },
    update: { execute: jest.fn() },
    changeStatus: { execute: jest.fn() },
    findAll: { execute: jest.fn() },
    findById: { execute: jest.fn() },
    history: { execute: jest.fn() },
  };

  const controller = new CustomerController(
    useCases.create as unknown as CreateCustomerUseCase,
    useCases.update as unknown as UpdateCustomerUseCase,
    useCases.changeStatus as unknown as ChangeStatusCustomerUseCase,
    useCases.findAll as unknown as FindAllCustomersUseCase,
    useCases.findById as unknown as FindByIdCustomerUseCase,
    useCases.history as unknown as GetCustomerHistoryUseCase,
  );

  return { controller, useCases };
}

async function captureError(action: Promise<unknown>): Promise<unknown> {
  try {
    await action;
  } catch (error) {
    return error;
  }
  throw new Error('Expected the action to fail');
}

describe('CustomerController', () => {
  describe('findById', () => {
    it('propagates NOT_FOUND as an ApplicationError so it maps to 404', async () => {
      const { controller, useCases } = buildController();
      useCases.findById.execute.mockResolvedValue(
        Result.fail(ApplicationError.notFound('Cliente no encontrado')),
      );

      const error = await captureError(controller.findById(CUSTOMER_ID));

      expect(error).toBeInstanceOf(ApplicationError);
      expect((error as ApplicationError).kind).toBe('NOT_FOUND');
    });
  });

  describe('findAll', () => {
    it('propagates failures as ApplicationError', async () => {
      const { controller, useCases } = buildController();
      useCases.findAll.execute.mockResolvedValue(
        Result.fail(ApplicationError.infrastructure()),
      );

      const error = await captureError(controller.findAll());

      expect(error).toBeInstanceOf(ApplicationError);
      expect((error as ApplicationError).kind).toBe('INFRASTRUCTURE');
    });
  });

  describe('update', () => {
    it('propagates CONFLICT as an ApplicationError so it maps to 409', async () => {
      const { controller, useCases } = buildController();
      useCases.update.execute.mockResolvedValue(
        Result.fail(ApplicationError.conflict('El correo ya esta en uso.')),
      );

      const error = await captureError(
        controller.update(CUSTOMER_ID, { email: 'other@example.com' }),
      );

      expect(error).toBeInstanceOf(ApplicationError);
      expect((error as ApplicationError).kind).toBe('CONFLICT');
      expect(useCases.update.execute).toHaveBeenCalledWith(CUSTOMER_ID, {
        email: 'other@example.com',
      });
    });
  });

  describe('changeStatus', () => {
    it('passes the requested status to the use case', async () => {
      const { controller, useCases } = buildController();
      const customer = {
        id: CUSTOMER_ID,
        firstName: 'Ana',
        lastName: 'Gómez',
        email: null,
        phone: null,
        status: false,
      };
      useCases.changeStatus.execute.mockResolvedValue(Result.ok(customer));

      const response = await controller.changeStatus(CUSTOMER_ID, {
        status: false,
      });

      expect(response).toEqual(customer);
      expect(useCases.changeStatus.execute).toHaveBeenCalledWith(CUSTOMER_ID, {
        status: false,
      });
    });

    it('toggles when no body is sent', async () => {
      const { controller, useCases } = buildController();
      useCases.changeStatus.execute.mockResolvedValue(Result.ok({}));

      await controller.changeStatus(CUSTOMER_ID, undefined);

      expect(useCases.changeStatus.execute).toHaveBeenCalledWith(CUSTOMER_ID, {
        status: undefined,
      });
    });

    it('propagates NOT_FOUND as an ApplicationError so it maps to 404', async () => {
      const { controller, useCases } = buildController();
      useCases.changeStatus.execute.mockResolvedValue(
        Result.fail(ApplicationError.notFound('Cliente no encontrado')),
      );

      const error = await captureError(
        controller.changeStatus(CUSTOMER_ID, { status: true }),
      );

      expect(error).toBeInstanceOf(ApplicationError);
      expect((error as ApplicationError).kind).toBe('NOT_FOUND');
    });
  });
});

// --- HTTP status mapping with the real use cases (from fix/review) ---

const PERSISTED_CUSTOMER_ID = '55555555-5555-4555-8555-555555555555';

function persisted(email: string | null): Customer {
  return Customer.fromPersistence({
    id: PERSISTED_CUSTOMER_ID,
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
    { execute: jest.fn() } as unknown as GetCustomerHistoryUseCase,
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

    const http = await httpOf(controller.findById(PERSISTED_CUSTOMER_ID));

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

    expect(result).toMatchObject({ id: PERSISTED_CUSTOMER_ID });
  });
});
