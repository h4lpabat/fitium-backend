import { RepositoryError } from 'src/domain/errors/repository.error';
import { PrismaService } from 'src/prisma/prisma.service';
import { PrismaPasswordResetTokenRepository } from './prisma-password-reset-token.repository';

const USER_ID = '7f1c2a54-3b9e-4c1d-8e2f-0a1b2c3d4e5f';
const TOKEN_HASH = 'b'.repeat(64);
const PASSWORD_HASH = '$2b$10$zyxwvutsrqponmlkjihgfezyxwvutsrqponmlkjihgfe9876';
const NOW = new Date('2026-12-21T10:00:00.000Z');
const EXPIRES_AT = new Date('2026-12-21T10:30:00.000Z');
const TRANSACTION_OPTIONS = { maxWait: 5000, timeout: 10000 };

function setup() {
  const tx = {
    passwordResetToken: {
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      create: jest.fn().mockResolvedValue({}),
      findUnique: jest.fn().mockResolvedValue({ userId: USER_ID }),
    },
    user: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
  };
  /** Errors thrown by the transaction callback, i.e. rolled back. */
  const rollbacks: unknown[] = [];
  const prisma = {
    $transaction: jest.fn(
      async (work: (client: typeof tx) => Promise<unknown>) => {
        try {
          return await work(tx);
        } catch (error) {
          rollbacks.push(error);
          throw error;
        }
      },
    ),
    passwordResetToken: { findFirst: jest.fn() },
  };

  return {
    prisma,
    tx,
    rollbacks,
    repository: new PrismaPasswordResetTokenRepository(
      prisma as unknown as PrismaService,
    ),
  };
}

describe('PrismaPasswordResetTokenRepository', () => {
  describe('issue', () => {
    it('issue() invalidates unused tokens of the user and creates the new one inside one transaction', async () => {
      const { repository, prisma, tx } = setup();

      const result = await repository.issue(
        USER_ID.toUpperCase(),
        TOKEN_HASH,
        EXPIRES_AT,
        NOW,
      );

      expect(result.isSuccess()).toBe(true);
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(tx.passwordResetToken.updateMany).toHaveBeenCalledWith({
        where: { userId: USER_ID, usedAt: null },
        data: { usedAt: NOW },
      });
      expect(tx.passwordResetToken.create).toHaveBeenCalledWith({
        data: {
          userId: USER_ID,
          tokenHash: TOKEN_HASH,
          expiresAt: EXPIRES_AT,
          createdAt: NOW,
        },
      });
      expect(
        tx.passwordResetToken.updateMany.mock.invocationCallOrder[0],
      ).toBeLessThan(tx.passwordResetToken.create.mock.invocationCallOrder[0]);
    });

    it('rejects a non-UUID user id without opening a transaction', async () => {
      const { repository, prisma } = setup();

      const result = await repository.issue(
        'nope',
        TOKEN_HASH,
        EXPIRES_AT,
        NOW,
      );

      expect(result.getError().code).toBe('VALIDATION');
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });

  describe('findLatestIssuedAt', () => {
    it("returns the createdAt of the user's most recent token", async () => {
      const { repository, prisma } = setup();
      prisma.passwordResetToken.findFirst.mockResolvedValue({ createdAt: NOW });

      const result = await repository.findLatestIssuedAt(USER_ID);

      expect(result.getValue()).toEqual(NOW);
      expect(prisma.passwordResetToken.findFirst).toHaveBeenCalledWith({
        where: { userId: USER_ID },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true },
      });
    });

    it('returns null when the user has no tokens', async () => {
      const { repository, prisma } = setup();
      prisma.passwordResetToken.findFirst.mockResolvedValue(null);

      const result = await repository.findLatestIssuedAt(USER_ID);

      expect(result.isSuccess()).toBe(true);
      expect(result.getValue()).toBeNull();
    });

    it('rejects a non-UUID user id without querying', async () => {
      const { repository, prisma } = setup();

      const result = await repository.findLatestIssuedAt('');

      expect(result.getError().code).toBe('VALIDATION');
      expect(prisma.passwordResetToken.findFirst).not.toHaveBeenCalled();
    });
  });

  describe('consumeAndSetPassword', () => {
    const consume = (repository: PrismaPasswordResetTokenRepository) =>
      repository.consumeAndSetPassword(TOKEN_HASH, PASSWORD_HASH, NOW);

    it('consumeAndSetPassword() marks the token used only if usedAt is null and expiresAt > now', async () => {
      const { repository, prisma, tx } = setup();

      const result = await consume(repository);

      expect(result.getValue()).toBe('RESET');
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(tx.passwordResetToken.updateMany).toHaveBeenCalledWith({
        where: { tokenHash: TOKEN_HASH, usedAt: null, expiresAt: { gt: NOW } },
        data: { usedAt: NOW },
      });
      expect(tx.passwordResetToken.findUnique).toHaveBeenCalledWith({
        where: { tokenHash: TOKEN_HASH },
        select: { userId: true },
      });
    });

    it('consumeAndSetPassword() updates passwordHash, increments tokenVersion and clears refresh fields only for an active user', async () => {
      const { repository, tx, rollbacks } = setup();

      await consume(repository);

      expect(tx.user.updateMany).toHaveBeenCalledWith({
        where: { id: USER_ID, isActive: true },
        data: {
          passwordHash: PASSWORD_HASH,
          tokenVersion: { increment: 1 },
          hashedRefreshToken: null,
          refreshTokenExpiresAt: null,
        },
      });
      expect(rollbacks).toEqual([]);
    });

    it('consumeAndSetPassword() returns INVALID when no token row was updated, without touching the user', async () => {
      const { repository, tx } = setup();
      tx.passwordResetToken.updateMany.mockResolvedValue({ count: 0 });

      const result = await consume(repository);

      expect(result.getValue()).toBe('INVALID');
      expect(tx.passwordResetToken.findUnique).not.toHaveBeenCalled();
      expect(tx.user.updateMany).not.toHaveBeenCalled();
    });

    it('consumeAndSetPassword() throws inside the transaction (rollback) and returns INVALID when the user update count is 0', async () => {
      const { repository, tx, rollbacks } = setup();
      tx.user.updateMany.mockResolvedValue({ count: 0 });

      const result = await consume(repository);

      expect(rollbacks).toHaveLength(1);
      expect(result.isSuccess()).toBe(true);
      expect(result.getValue()).toBe('INVALID');
    });
  });

  describe('sibling tokens', () => {
    it('marks every other unused token of the user as used after setting the password', async () => {
      const { repository, tx } = setup();

      await repository.consumeAndSetPassword(TOKEN_HASH, PASSWORD_HASH, NOW);

      expect(tx.passwordResetToken.updateMany).toHaveBeenCalledTimes(2);
      expect(tx.passwordResetToken.updateMany).toHaveBeenLastCalledWith({
        where: { userId: USER_ID, usedAt: null },
        data: { usedAt: NOW },
      });
      expect(tx.user.updateMany.mock.invocationCallOrder[0]).toBeLessThan(
        tx.passwordResetToken.updateMany.mock.invocationCallOrder[1],
      );
    });

    it('leaves the other tokens alone when the user is not active', async () => {
      const { repository, tx } = setup();
      tx.user.updateMany.mockResolvedValue({ count: 0 });

      await repository.consumeAndSetPassword(TOKEN_HASH, PASSWORD_HASH, NOW);

      expect(tx.passwordResetToken.updateMany).toHaveBeenCalledTimes(1);
    });
  });

  it('rolls back and returns INVALID when the consumed token row cannot be read', async () => {
    const { repository, tx, rollbacks } = setup();
    tx.passwordResetToken.findUnique.mockResolvedValue(null);

    const result = await repository.consumeAndSetPassword(
      TOKEN_HASH,
      PASSWORD_HASH,
      NOW,
    );

    expect(rollbacks).toHaveLength(1);
    expect(result.getValue()).toBe('INVALID');
    expect(tx.user.updateMany).not.toHaveBeenCalled();
  });

  describe('transaction limits', () => {
    const operations = {
      issue: (repository: PrismaPasswordResetTokenRepository) =>
        repository.issue(USER_ID, TOKEN_HASH, EXPIRES_AT, NOW),
      consumeAndSetPassword: (repository: PrismaPasswordResetTokenRepository) =>
        repository.consumeAndSetPassword(TOKEN_HASH, PASSWORD_HASH, NOW),
    };

    it.each(Object.entries(operations))(
      '%s() runs with the same limits as UnitOfWork',
      async (_name, run) => {
        const { repository, prisma } = setup();

        await run(repository);

        expect(prisma.$transaction).toHaveBeenCalledWith(
          expect.any(Function),
          TRANSACTION_OPTIONS,
        );
      },
    );

    it.each(
      Object.entries(operations).flatMap(([name, run]) =>
        ['P2028', 'P2034'].map((code) => [name, code, run] as const),
      ),
    )(
      '%s() maps an interrupted transaction (%s) to a retryable UNAVAILABLE error',
      async (_name, code, run) => {
        const { repository, prisma } = setup();
        const failure = Object.assign(new Error('transaction closed'), {
          code,
        });
        prisma.$transaction.mockRejectedValue(failure);

        const result = await run(repository);

        expect(result.isFailure()).toBe(true);
        expect((result.getError() as RepositoryError).code).toBe('UNAVAILABLE');
        expect((result.getError() as RepositoryError).cause).toBe(failure);
      },
    );
  });

  describe('failures', () => {
    it('maps Prisma errors to RepositoryError', async () => {
      const { repository, prisma, tx } = setup();
      const failure = new Error('boom');
      tx.passwordResetToken.create.mockRejectedValue(failure);
      tx.user.updateMany.mockRejectedValue(failure);
      prisma.passwordResetToken.findFirst.mockRejectedValue(failure);

      const results = [
        await repository.issue(USER_ID, TOKEN_HASH, EXPIRES_AT, NOW),
        await repository.findLatestIssuedAt(USER_ID),
        await repository.consumeAndSetPassword(TOKEN_HASH, PASSWORD_HASH, NOW),
      ];

      for (const result of results) {
        expect(result.isFailure()).toBe(true);
        expect(result.getError()).toBeInstanceOf(RepositoryError);
        expect(result.getError().cause).toBe(failure);
      }
    });
  });
});
