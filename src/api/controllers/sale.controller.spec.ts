import { HttpStatus, RequestMethod } from '@nestjs/common';
import {
  HTTP_CODE_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { toHttp } from 'src/api/interceptors/to-http.testspec';
import { ApplicationError } from 'src/application/errors/application.error';
import { SaleErrorCode } from 'src/application/errors/sale-error-codes';
import { CancelSaleUseCase } from 'src/application/use-cases/sale/cancel-sale.use-case';
import { Result } from 'src/shared/result';
import { SaleController } from './sale.controller';

const USER_ID = '22222222-2222-4222-8222-222222222222';
const SALE_ID = '77777777-7777-4777-8777-777777777777';

function controllerWith(execute: jest.Mock) {
  const unused = {} as never;
  return new SaleController(unused, unused, unused, unused, {
    execute,
  } as unknown as CancelSaleUseCase);
}

async function httpOf(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return toHttp(error);
  }
  throw new Error('se esperaba un error');
}

describe('SaleController: anulación', () => {
  it('POST :id/cancel responde 200', () => {
    const handler = (
      SaleController.prototype as unknown as Record<string, object>
    ).cancel;

    expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe(':id/cancel');
    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(
      RequestMethod.POST,
    );
    expect(Reflect.getMetadata(HTTP_CODE_METADATA, handler)).toBe(
      HttpStatus.OK,
    );
  });

  it('delega con el usuario del JWT, el id y el motivo', async () => {
    const execute = jest.fn(async () => Result.ok({ id: SALE_ID }));
    const controller = controllerWith(execute);

    const body = await controller.cancel(USER_ID, SALE_ID, {
      reason: 'Cliente desistió',
    });

    expect(execute).toHaveBeenCalledWith(USER_ID, SALE_ID, {
      reason: 'Cliente desistió',
    });
    expect(body).toEqual({ id: SALE_ID });
  });

  it('caja cerrada -> 409 SALE_CASH_REGISTER_CLOSED; motivo inválido -> 400', async () => {
    const closed = controllerWith(
      jest.fn(async () =>
        Result.fail(
          ApplicationError.conflict(
            'cerrada',
            SaleErrorCode.CASH_REGISTER_CLOSED,
          ),
        ),
      ),
    );
    const closedHttp = await httpOf(
      closed.cancel(USER_ID, SALE_ID, { reason: 'Cliente desistió' }),
    );
    expect(closedHttp.status).toBe(409);
    expect(closedHttp.body.code).toBe('SALE_CASH_REGISTER_CLOSED');

    const invalid = controllerWith(
      jest.fn(async () =>
        Result.fail(
          ApplicationError.validation(
            'corto',
            SaleErrorCode.INVALID_CANCELLATION_REASON,
          ),
        ),
      ),
    );
    const invalidHttp = await httpOf(
      invalid.cancel(USER_ID, SALE_ID, { reason: 'ab' }),
    );
    expect(invalidHttp.status).toBe(400);
    expect(invalidHttp.body.code).toBe('SALE_INVALID_CANCELLATION_REASON');
  });

  it('plan posterior encadenado -> 409 SALE_HAS_LATER_MEMBERSHIP con la venta posterior en details', async () => {
    const LATER_SALE_ID = '78888888-7777-4777-8777-777777777777';
    const controller = controllerWith(
      jest.fn(async () =>
        Result.fail(
          ApplicationError.conflict(
            'El cliente tiene un plan posterior comprado después de este. Anula primero esa venta.',
            SaleErrorCode.HAS_LATER_MEMBERSHIP,
            { saleId: SALE_ID, laterSaleId: LATER_SALE_ID },
          ),
        ),
      ),
    );

    const http = await httpOf(
      controller.cancel(USER_ID, SALE_ID, { reason: 'Cliente desistió' }),
    );

    expect(http.status).toBe(409);
    expect(http.body.code).toBe('SALE_HAS_LATER_MEMBERSHIP');
    expect(http.body.message).toBe(
      'El cliente tiene un plan posterior comprado después de este. Anula primero esa venta.',
    );
    expect(
      (http.body as unknown as { details: { laterSaleId: string } }).details
        .laterSaleId,
    ).toBe(LATER_SALE_ID);
  });
});
