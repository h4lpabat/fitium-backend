import { z } from 'zod';
import { MAX_PAGE, paginationFields } from './pagination';

const schema = z.object(paginationFields);

describe('paginationFields.page (M-A)', () => {
  it('acepta page = 1_000_000 (límite)', () => {
    expect(MAX_PAGE).toBe(1_000_000);
    expect(schema.safeParse({ page: '1000000' }).success).toBe(true);
  });

  it('rechaza page > 1_000_000 con mensaje claro', () => {
    const result = schema.safeParse({ page: '1000001' });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].message).toBe(
      'La página no puede superar 1000000',
    );
  });

  it('rechaza un page enorme (p. ej. 1e300) en vez de producir un skip no seguro', () => {
    expect(schema.safeParse({ page: '1e300' }).success).toBe(false);
  });
});
