import { PrismaService } from 'src/prisma/prisma.service';
import { PrismaCustomerRepository } from './prisma-customer.repository';

describe('PrismaCustomerRepository', () => {
  describe('findAll', () => {
    it('does not filter customers by active status', async () => {
      const findMany = jest.fn().mockResolvedValue([
        {
          id: '11111111-1111-4111-8111-111111111111',
          firstName: 'Ana',
          lastName: 'Gómez',
          email: null,
          phone: null,
          isActive: false,
          createdAt: new Date('2025-01-01T00:00:00.000Z'),
          updatedAt: new Date('2025-01-01T00:00:00.000Z'),
        },
      ]);
      const client = { customer: { findMany } } as unknown as PrismaService;

      const result = await new PrismaCustomerRepository(client).findAll();

      expect(result.isSuccess()).toBe(true);
      expect(result.getValue()).toHaveLength(1);
      expect(findMany).toHaveBeenCalledTimes(1);
      const [queryArguments] = findMany.mock.calls[0] ?? [];
      expect(queryArguments?.where?.isActive).toBeUndefined();
    });
  });
});
