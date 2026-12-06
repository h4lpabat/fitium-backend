import { ApplicationError } from 'src/application/errors/application.error';
import { ChangeStatusCustomerUseCase } from 'src/application/use-cases/customer/change-status-customer.use-case';
import { CreateCustomerUseCase } from 'src/application/use-cases/customer/create-customer.use-case';
import { FindAllCustomersUseCase } from 'src/application/use-cases/customer/find-all-customers.use-case';
import { FindByIdCustomerUseCase } from 'src/application/use-cases/customer/find-by-id-customer.use-case';
import { GetCustomerHistoryUseCase } from 'src/application/use-cases/customer/get-customer-history.use-case';
import { UpdateCustomerUseCase } from 'src/application/use-cases/customer/update-customer.use-case';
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
