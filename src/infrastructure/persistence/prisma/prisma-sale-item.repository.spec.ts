import { Prisma } from 'src/generated/prisma/client';
import { PrismaService } from 'src/prisma/prisma.service';
import { PrismaSaleItemRepository } from './prisma-sale-item.repository';

const SALE_ID = '77777777-7777-4777-8777-777777777777';
const ITEM_ID = '33333333-3333-4333-8333-333333333333';
const PRODUCT_ID = '11111111-1111-4111-8111-111111111111';
const NOW = new Date('2026-01-10T10:00:00.000Z');

function record(overrides: Record<string, unknown> = {}) {
  return {
    id: ITEM_ID,
    saleId: SALE_ID,
    productId: PRODUCT_ID,
    planId: null,
    description: 'Proteína Whey 2 lb',
    quantity: 3,
    unitPrice: 25_000,
    subtotal: 75_000,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function setup() {
  const saleDetail = {
    findUnique: jest.fn(),
    findMany: jest.fn(),
  };
  const repository = new PrismaSaleItemRepository({
    saleDetail,
  } as unknown as PrismaService);

  return { repository, saleDetail };
}

describe('PrismaSaleItemRepository', () => {
  it('valida el UUID antes de consultar (no llega a la BD)', async () => {
    const { repository, saleDetail } = setup();

    const byId = await repository.findById('no-es-uuid');
    const bySale = await repository.findBySaleId('   ');

    expect(byId.getError().code).toBe('VALIDATION');
    expect(bySale.getError().code).toBe('VALIDATION');
    expect(saleDetail.findUnique).not.toHaveBeenCalled();
    expect(saleDetail.findMany).not.toHaveBeenCalled();
  });

  it('findById normaliza el id y mapea a SaleItem', async () => {
    const { repository, saleDetail } = setup();
    saleDetail.findUnique.mockResolvedValueOnce(record());

    const result = await repository.findById(` ${ITEM_ID.toUpperCase()} `);

    expect(saleDetail.findUnique).toHaveBeenCalledWith({
      where: { id: ITEM_ID },
    });
    const item = result.getValue();
    expect(item?.id).toBe(ITEM_ID);
    expect(item?.isProductLine()).toBe(true);
  });

  it('findById devuelve null si no existe', async () => {
    const { repository, saleDetail } = setup();
    saleDetail.findUnique.mockResolvedValueOnce(null);

    expect((await repository.findById(ITEM_ID)).getValue()).toBeNull();
  });

  it('findBySaleId ordena por createdAt asc + id asc', async () => {
    const { repository, saleDetail } = setup();
    saleDetail.findMany.mockResolvedValueOnce([record()]);

    const result = await repository.findBySaleId(SALE_ID);

    expect(saleDetail.findMany).toHaveBeenCalledWith({
      where: { saleId: SALE_ID },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    expect(result.getValue()).toHaveLength(1);
  });

  it('un registro que rompe invariantes se reporta como UNKNOWN', async () => {
    const { repository, saleDetail } = setup();
    saleDetail.findMany.mockResolvedValueOnce([
      record(),
      record({ subtotal: 1 }),
    ]);

    const result = await repository.findBySaleId(SALE_ID);

    expect(result.getError().code).toBe('UNKNOWN');
  });

  it('traduce errores de Prisma con prisma-error.mapper', async () => {
    const { repository, saleDetail } = setup();
    saleDetail.findUnique.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError("Can't reach database", {
        code: 'P1001',
        clientVersion: 'test',
      }),
    );

    const result = await repository.findById(ITEM_ID);

    expect(result.getError().code).toBe('UNAVAILABLE');
  });
});
