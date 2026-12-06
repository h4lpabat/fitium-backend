import { toPageArgs } from './page-args';

describe('toPageArgs (M-A)', () => {
  it('página 1_000_000 con 100 por página -> skip seguro', () => {
    const result = toPageArgs({ page: 1_000_000, pageSize: 100 }, 'Sale');
    expect(result.getValue()).toEqual({ skip: 99_999_900, take: 100 });
  });

  it('página por encima de 1_000_000 -> error de validación (nunca un skip no seguro)', () => {
    for (const page of [1_000_001, Number.MAX_SAFE_INTEGER, 1e300]) {
      const result = toPageArgs({ page, pageSize: 100 }, 'Sale');
      expect(result.isFailure()).toBe(true);
    }
  });
});
