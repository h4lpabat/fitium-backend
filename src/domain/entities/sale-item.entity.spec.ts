import { MAX_COP_AMOUNT } from '../value-objects/money.vo';
import { SaleItem } from './sale-item.entity';

const ID = '33333333-3333-4333-8333-333333333333';
const SALE_ID = '77777777-7777-4777-8777-777777777777';
const PRODUCT_ID = '11111111-1111-4111-8111-111111111111';
const PLAN_ID = '44444444-4444-4444-8444-444444444444';
const CREATED_AT = new Date('2026-01-10T10:00:00.000Z');
const UPDATED_AT = new Date('2026-01-10T10:00:00.000Z');

function props(overrides: Record<string, unknown> = {}) {
  return {
    saleId: SALE_ID,
    productId: PRODUCT_ID,
    planId: null,
    description: 'Proteína Whey 2 lb',
    quantity: 3,
    unitPrice: 25_000,
    subtotal: 75_000,
    ...overrides,
  } as Parameters<typeof SaleItem.create>[0];
}

function persisted(overrides: Record<string, unknown> = {}) {
  return {
    id: ID,
    ...props(),
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
    ...overrides,
  } as Parameters<typeof SaleItem.fromPersistence>[0];
}

function errorOf(result: { isFailure(): boolean; getError(): unknown }) {
  expect(result.isFailure()).toBe(true);
  return result.getError() as { code: string; details?: { field?: string } };
}

describe('SaleItem entity', () => {
  describe('create', () => {
    it('crea una línea de producto válida sin id ni fechas y normaliza', () => {
      const result = SaleItem.create(
        props({
          saleId: `  ${SALE_ID.toUpperCase()} `,
          productId: PRODUCT_ID.toUpperCase(),
          description: '  Proteína Whey 2 lb  ',
        }),
      );

      expect(result.isSuccess()).toBe(true);
      const item = result.getValue();
      expect(item.id).toBeNull();
      expect(item.isPersisted()).toBe(false);
      expect(item.saleId).toBe(SALE_ID);
      expect(item.productId).toBe(PRODUCT_ID);
      expect(item.planId).toBeNull();
      expect(item.description).toBe('Proteína Whey 2 lb');
      expect(item.quantity).toBe(3);
      expect(item.unitPrice).toBe(25_000);
      expect(item.subtotal).toBe(75_000);
      expect(item.isProductLine()).toBe(true);
      expect(item.isPlanLine()).toBe(false);
      expect(item.createdAt).toBeNull();
    });

    it('crea una línea de plan válida', () => {
      const result = SaleItem.create(
        props({ productId: null, planId: PLAN_ID }),
      );

      expect(result.isSuccess()).toBe(true);
      expect(result.getValue().isPlanLine()).toBe(true);
      expect(result.getValue().isProductLine()).toBe(false);
    });

    it('trata undefined como ausencia de referencia', () => {
      const result = SaleItem.create(props({ planId: undefined }));
      expect(result.isSuccess()).toBe(true);
      expect(result.getValue().planId).toBeNull();
    });

    describe('producto XOR plan', () => {
      it('rechaza una línea sin producto ni plan', () => {
        const error = errorOf(
          SaleItem.create(props({ productId: null, planId: null })),
        );
        expect(error.code).toBe('VALIDATION');
      });

      it('rechaza una línea con producto y plan a la vez', () => {
        const error = errorOf(
          SaleItem.create(props({ productId: PRODUCT_ID, planId: PLAN_ID })),
        );
        expect(error.code).toBe('VALIDATION');
      });

      it('rechaza un productId o planId que no es UUID', () => {
        expect(
          errorOf(SaleItem.create(props({ productId: 'abc' }))).details?.field,
        ).toBe('productId');
        expect(
          errorOf(SaleItem.create(props({ productId: null, planId: '' })))
            .details?.field,
        ).toBe('planId');
      });
    });

    it('rechaza un saleId inválido o que no es texto', () => {
      expect(errorOf(SaleItem.create(props({ saleId: 'x' }))).code).toBe(
        'VALIDATION',
      );
      expect(errorOf(SaleItem.create(props({ saleId: 123 }))).code).toBe(
        'VALIDATION',
      );
    });

    describe('subtotal', () => {
      it('rechaza un subtotal distinto de cantidad × precio', () => {
        const error = errorOf(SaleItem.create(props({ subtotal: 74_999 })));
        expect(error.code).toBe('INVALID_AMOUNT');
        expect(error.details?.field).toBe('subtotal');
      });

      it('rechaza un subtotal por encima de MAX_COP_AMOUNT aunque sea coherente', () => {
        const error = errorOf(
          SaleItem.create(
            props({
              quantity: 2,
              unitPrice: MAX_COP_AMOUNT,
              subtotal: MAX_COP_AMOUNT * 2,
            }),
          ),
        );
        expect(error.code).toBe('INVALID_AMOUNT');
        expect(error.details?.field).toBe('subtotal');
      });

      it('acepta el subtotal en el tope MAX_COP_AMOUNT', () => {
        expect(
          SaleItem.create(
            props({
              quantity: 1,
              unitPrice: MAX_COP_AMOUNT,
              subtotal: MAX_COP_AMOUNT,
            }),
          ).isSuccess(),
        ).toBe(true);
      });
    });

    describe('montos', () => {
      it.each([
        ['negativo', -1],
        ['decimal', 10.5],
        ['NaN', Number.NaN],
        ['Infinity', Number.POSITIVE_INFINITY],
        ['texto', '25000'],
        ['por encima del máximo', MAX_COP_AMOUNT + 1],
      ])('rechaza un precio unitario %s', (_label, unitPrice) => {
        const error = errorOf(SaleItem.create(props({ unitPrice })));
        expect(error.code).toBe('INVALID_AMOUNT');
        expect(error.details?.field).toBe('unitPrice');
      });

      it('acepta precio unitario 1', () => {
        expect(
          SaleItem.create(
            props({ quantity: 1, unitPrice: 1, subtotal: 1 }),
          ).isSuccess(),
        ).toBe(true);
      });

      it('acepta una línea a 0 pesos (obsequio) con subtotal 0', () => {
        expect(
          SaleItem.create(
            props({ quantity: 2, unitPrice: 0, subtotal: 0 }),
          ).isSuccess(),
        ).toBe(true);
      });

      it('rechaza subtotal distinto de 0 si el precio es 0', () => {
        const error = errorOf(
          SaleItem.create(props({ quantity: 2, unitPrice: 0, subtotal: 1 })),
        );
        expect(error.details?.field).toBe('subtotal');
      });

      it('rechaza un subtotal negativo', () => {
        const error = errorOf(SaleItem.create(props({ subtotal: -75_000 })));
        expect(error.details?.field).toBe('subtotal');
      });

      it('rechaza un subtotal decimal', () => {
        const error = errorOf(SaleItem.create(props({ subtotal: 75_000.5 })));
        expect(error.details?.field).toBe('subtotal');
      });
    });

    describe('cantidad', () => {
      it.each([
        ['cero', 0],
        ['negativa', -2],
        ['decimal', 1.5],
        ['NaN', Number.NaN],
        ['texto', '3'],
        ['por encima del tope', 1_000_001],
      ])('rechaza una cantidad %s', (_label, quantity) => {
        const error = errorOf(SaleItem.create(props({ quantity })));
        expect(error.code).toBe('VALIDATION');
        expect(error.details?.field).toBe('quantity');
      });

      it('acepta la cantidad en el tope (1.000.000)', () => {
        expect(
          SaleItem.create(
            props({ quantity: 1_000_000, unitPrice: 1, subtotal: 1_000_000 }),
          ).isSuccess(),
        ).toBe(true);
      });
    });

    describe('descripción', () => {
      it.each([
        ['vacía', ''],
        ['solo espacios', '    '],
        ['con salto de línea', 'Whey\nProteína'],
        ['con tabulador', 'Whey\tProteína'],
        ['con NUL', 'Whey\u0000'],
        ['con DEL', 'Whey\u007F'],
        ['con zero-width space', 'Wh​ey'],
        ['con override bidireccional', 'Whey‮'],
        ['con BOM', '﻿Whey'],
        ['que no es texto', 42],
        ['nula', null],
      ])('rechaza una descripción %s', (_label, description) => {
        const error = errorOf(SaleItem.create(props({ description })));
        expect(error.code).toBe('VALIDATION');
        expect(error.details?.field).toBe('description');
      });

      it('rechaza más de 150 caracteres', () => {
        const error = errorOf(
          SaleItem.create(props({ description: 'a'.repeat(151) })),
        );
        expect(error.details?.field).toBe('description');
      });

      it('acepta 150 caracteres contados como puntos de código (emoji = 1)', () => {
        // 150 emojis = 300 unidades UTF-16, pero 150 caracteres en PostgreSQL.
        const result = SaleItem.create(
          props({ description: '💪'.repeat(150) }),
        );
        expect(result.isSuccess()).toBe(true);
      });

      it('recorta el espacio final que puede dejar el truncado a 150', () => {
        const result = SaleItem.create(
          props({ description: `${'a'.repeat(149)} ` }),
        );
        expect(result.getValue().description).toBe('a'.repeat(149));
      });
    });
  });

  describe('fromPersistence', () => {
    it('reconstruye una línea válida con id y fechas (copias defensivas)', () => {
      const result = SaleItem.fromPersistence(persisted());

      expect(result.isSuccess()).toBe(true);
      const item = result.getValue();
      expect(item.id).toBe(ID);
      expect(item.isPersisted()).toBe(true);
      expect(item.createdAt).toEqual(CREATED_AT);
      expect(item.updatedAt).toEqual(UPDATED_AT);

      const createdAt = item.createdAt as Date;
      createdAt.setFullYear(1999);
      expect(item.createdAt).toEqual(CREATED_AT);
    });

    it('rechaza un id inválido', () => {
      const error = errorOf(SaleItem.fromPersistence(persisted({ id: 'x' })));
      expect(error.details?.field).toBe('id');
    });

    it('revalida invariantes: subtotal incoherente', () => {
      const error = errorOf(
        SaleItem.fromPersistence(persisted({ subtotal: 1 })),
      );
      expect(error.code).toBe('INVALID_AMOUNT');
    });

    it('revalida invariantes: producto y plan a la vez', () => {
      expect(
        SaleItem.fromPersistence(persisted({ planId: PLAN_ID })).isFailure(),
      ).toBe(true);
    });

    it('rechaza fechas inválidas', () => {
      expect(
        SaleItem.fromPersistence(
          persisted({ createdAt: new Date('invalid') }),
        ).isFailure(),
      ).toBe(true);
      expect(
        SaleItem.fromPersistence(
          persisted({ updatedAt: '2026-01-01' }),
        ).isFailure(),
      ).toBe(true);
    });
  });

  describe('equals', () => {
    it('compara por id solo si ambas están persistidas', () => {
      const a = SaleItem.fromPersistence(persisted()).getValue();
      const b = SaleItem.fromPersistence(persisted()).getValue();
      const draft = SaleItem.create(props()).getValue();

      expect(a.equals(b)).toBe(true);
      expect(a.equals(draft)).toBe(false);
      expect(draft.equals(draft)).toBe(false);
      expect(a.equals(null)).toBe(false);
    });
  });
});
