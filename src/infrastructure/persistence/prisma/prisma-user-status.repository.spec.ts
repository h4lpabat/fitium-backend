import { PrismaService } from 'src/prisma/prisma.service';
import { PrismaUserRepository } from './prisma-user.repository';

// Sin BD: estas pruebas fijan la forma exacta de las sentencias (where/data y
// SQL del bloqueo). La semántica de bloqueo en PostgreSQL NO se verifica aquí.

const TARGET_ID = '7f1c2a54-3b9e-4c1d-8e2f-0a1b2c3d4e5f';
const ACTOR_ID = '1a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d';

function setup() {
  const prisma = {
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
    user: { updateMany: jest.fn() },
  };
  // Transacción interactiva simulada: ejecuta el trabajo con el mismo cliente.
  prisma.$transaction.mockImplementation(
    async (work: (tx: unknown) => Promise<unknown>) => work(prisma),
  );

  return {
    prisma,
    repository: new PrismaUserRepository(prisma as unknown as PrismaService),
  };
}

/** Reconstruye el SQL de una llamada a plantilla etiquetada. */
function sqlOf(call: unknown[]): { text: string; values: unknown[] } {
  const [strings, ...values] = call as [TemplateStringsArray, ...unknown[]];
  return { text: strings.join('$?').replace(/\s+/g, ' ').trim(), values };
}

describe('PrismaUserRepository (estado y sesiones)', () => {
  describe('deactivateAndRevokeSessions', () => {
    it('bloquea los activos en orden y desactiva + revoca en un solo updateMany', async () => {
      const { repository, prisma } = setup();
      prisma.$queryRaw.mockResolvedValue([{ id: ACTOR_ID }, { id: TARGET_ID }]);
      prisma.user.updateMany.mockResolvedValue({ count: 1 });

      const result = await repository.deactivateAndRevokeSessions(
        TARGET_ID.toUpperCase(),
        ACTOR_ID,
      );

      expect(result.getValue()).toBe('DEACTIVATED');
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      const { text, values } = sqlOf(prisma.$queryRaw.mock.calls[0]);
      expect(text).toBe(
        'SELECT "id" FROM "users" WHERE "is_active" = true ORDER BY "id" FOR NO KEY UPDATE',
      );
      expect(values).toEqual([]);
      expect(prisma.user.updateMany).toHaveBeenCalledTimes(1);
      expect(prisma.user.updateMany).toHaveBeenCalledWith({
        where: { id: TARGET_ID, isActive: true },
        data: {
          isActive: false,
          tokenVersion: { increment: 1 },
          hashedRefreshToken: null,
          refreshTokenExpiresAt: null,
        },
      });
    });

    it('count 0 → ALREADY_INACTIVE', async () => {
      const { repository, prisma } = setup();
      prisma.$queryRaw.mockResolvedValue([{ id: ACTOR_ID }, { id: TARGET_ID }]);
      prisma.user.updateMany.mockResolvedValue({ count: 0 });

      const result = await repository.deactivateAndRevokeSessions(
        TARGET_ID,
        ACTOR_ID,
      );

      expect(result.getValue()).toBe('ALREADY_INACTIVE');
    });

    it.each([
      ['objetivo no activo', [{ id: ACTOR_ID }], 'ALREADY_INACTIVE'],
      ['objetivo único activo', [{ id: TARGET_ID }], 'LAST_ACTIVE_USER'],
      [
        'actor ya inactivo',
        [{ id: TARGET_ID }, { id: '33333333-3333-4333-8333-333333333333' }],
        'ACTOR_INACTIVE',
      ],
    ])('%s → %s sin escribir', async (_label, rows, expected) => {
      const { repository, prisma } = setup();
      prisma.$queryRaw.mockResolvedValue(rows);

      const result = await repository.deactivateAndRevokeSessions(
        TARGET_ID,
        ACTOR_ID,
      );

      expect(result.getValue()).toBe(expected);
      expect(prisma.user.updateMany).not.toHaveBeenCalled();
    });

    it('actor = objetivo (aunque cambie el formato) → SELF sin consultar', async () => {
      const { repository, prisma } = setup();

      const result = await repository.deactivateAndRevokeSessions(
        TARGET_ID.toUpperCase(),
        ` ${TARGET_ID} `,
      );

      expect(result.getValue()).toBe('SELF');
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('id no UUID → VALIDATION sin consultar', async () => {
      const { repository, prisma } = setup();

      const result = await repository.deactivateAndRevokeSessions(
        "x' OR 1=1 --",
        ACTOR_ID,
      );

      expect(result.getError().code).toBe('VALIDATION');
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('P2028/P2034 que escapa de la transacción (no KnownRequestError) → UNAVAILABLE', async () => {
      const { repository, prisma } = setup();
      prisma.$transaction.mockRejectedValue(
        Object.assign(new Error('Transaction already closed'), {
          code: 'P2028',
        }),
      );

      const result = await repository.deactivateAndRevokeSessions(
        TARGET_ID,
        ACTOR_ID,
      );

      expect(result.getError().code).toBe('UNAVAILABLE');
    });

    it('ligado a una transacción (sin $transaction): usa ese cliente', async () => {
      const prisma = {
        $queryRaw: jest
          .fn()
          .mockResolvedValue([{ id: ACTOR_ID }, { id: TARGET_ID }]),
        user: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      };
      const repository = new PrismaUserRepository(
        {} as PrismaService,
      ).withTransaction(prisma as never);

      const result = await repository.deactivateAndRevokeSessions(
        TARGET_ID,
        ACTOR_ID,
      );

      expect(result.getValue()).toBe('DEACTIVATED');
      expect(prisma.user.updateMany).toHaveBeenCalledTimes(1);
    });
  });

  describe('activateAndRevokeSessions', () => {
    it('reactiva sin restaurar sesiones: updateMany condicionado a isActive false', async () => {
      const { repository, prisma } = setup();
      prisma.user.updateMany.mockResolvedValue({ count: 1 });

      const result = await repository.activateAndRevokeSessions(TARGET_ID);

      expect(result.getValue()).toBe(true);
      expect(prisma.user.updateMany).toHaveBeenCalledWith({
        where: { id: TARGET_ID, isActive: false },
        data: {
          isActive: true,
          tokenVersion: { increment: 1 },
          hashedRefreshToken: null,
          refreshTokenExpiresAt: null,
        },
      });
    });

    it('count 0 → false', async () => {
      const { repository, prisma } = setup();
      prisma.user.updateMany.mockResolvedValue({ count: 0 });

      const result = await repository.activateAndRevokeSessions(TARGET_ID);

      expect(result.getValue()).toBe(false);
    });
  });

  describe('isActive en los CAS de sesión', () => {
    it('startSession exige isActive: true', async () => {
      const { repository, prisma } = setup();
      prisma.user.updateMany.mockResolvedValue({ count: 1 });

      await repository.startSession(TARGET_ID, 3, 'h'.repeat(64), new Date());

      expect(prisma.user.updateMany.mock.calls[0][0].where).toEqual({
        id: TARGET_ID,
        tokenVersion: 3,
        isActive: true,
      });
    });

    it('rotateRefreshToken exige isActive: true', async () => {
      const { repository, prisma } = setup();
      prisma.user.updateMany.mockResolvedValue({ count: 1 });

      await repository.rotateRefreshToken(
        TARGET_ID,
        3,
        'o'.repeat(64),
        'n'.repeat(64),
        new Date(),
      );

      expect(prisma.user.updateMany.mock.calls[0][0].where).toMatchObject({
        id: TARGET_ID,
        tokenVersion: 3,
        isActive: true,
        hashedRefreshToken: 'o'.repeat(64),
      });
    });
  });
});
