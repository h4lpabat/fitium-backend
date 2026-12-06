import { ROUTE_ARGS_METADATA } from '@nestjs/common/constants';
import { RouteParamtypes } from '@nestjs/common/enums/route-paramtypes.enum';
import { FindMembershipsByCustomerUseCase } from 'src/application/use-cases/membership/find-memberships-by-customer.use-case';
import { Result } from 'src/shared/result';
import { MembershipController } from './membership.controller';

const CUSTOMER_ID = '66666666-6666-4666-8666-666666666666';

describe('MembershipController: historial por cliente paginado', () => {
  it('GET customer/:customerId lee la paginación de la query', () => {
    const args = Reflect.getMetadata(
      ROUTE_ARGS_METADATA,
      MembershipController,
      'findByCustomer',
    ) as Record<string, { index: number }>;

    const kinds = Object.keys(args).map((key) => Number(key.split(':')[0]));
    expect(kinds).toContain(RouteParamtypes.QUERY);
  });

  it('delega el id y la página al caso de uso', async () => {
    const page = { items: [], page: 2, pageSize: 10, total: 0 };
    const execute = jest.fn(async () => Result.ok(page));
    const unused = {} as never;
    const controller = new MembershipController(
      unused,
      { execute } as unknown as FindMembershipsByCustomerUseCase,
      unused,
    );

    const body = await controller.findByCustomer(CUSTOMER_ID, {
      page: 2,
      pageSize: 10,
    });

    expect(execute).toHaveBeenCalledWith(CUSTOMER_ID, {
      page: 2,
      pageSize: 10,
    });
    expect(body).toEqual(page);
  });
});
