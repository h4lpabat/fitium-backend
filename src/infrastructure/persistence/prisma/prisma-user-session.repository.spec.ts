import { Prisma } from 'src/generated/prisma/client';
import { UserSession } from 'src/domain/entities/user-session.entity';
import { RepositoryError } from 'src/domain/errors/repository.error';
import { PrismaService } from 'src/prisma/prisma.service';
import { PrismaUserSessionRepository } from './prisma-user-session.repository';

// No database: these specs pin the exact statements (where/data and raw SQL).
// How PostgreSQL applies the locks is NOT verified here.

const SESSION_ID = '5b0e7c1d-2f3a-4b5c-9d6e-7f8091a2b3c4';
const USER_ID = '7f1c2a54-3b9e-4c1d-8e2f-0a1b2c3d4e5f';
const HASH = 'a'.repeat(64);
const NEW_HASH = 'b'.repeat(64);
const NOW = new Date('2026-12-27T10:00:00.000Z');
const LATER = new Date('2026-12-27T11:00:00.000Z');
const EXPIRES_AT = new Date('2027-01-03T10:00:00.000Z');
const TRANSACTION_OPTIONS = { maxWait: 5000, timeout: 10000 };

const session = UserSession.create(
  {
    id: SESSION_ID,
    userId: USER_ID,
    tokenVersion: 3,
    refreshTokenHash: HASH,
    expiresAt: EXPIRES_AT,
  },
  NOW,
).getValue();

const record = {
  id: SESSION_ID,
  userId: USER_ID,
  tokenVersion: 3,
  refreshTokenHash: HASH,
  expiresAt: EXPIRES_AT,
  createdAt: NOW,
  lastUsedAt: NOW,
};

function setup() {
  const tx = {
    $queryRaw: jest.fn().mockResolvedValue([{ id: USER_ID }]),
    userSession: {
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn().mockResolvedValue(record),
    },
  };
  const prisma = {
    $transaction: jest.fn(
      async (work: (client: typeof tx) => Promise<unknown>) => work(tx),
    ),
    $executeRaw: jest.fn().mockResolvedValue(1),
    userSession: {
      findFirst: jest.fn().mockResolvedValue(record),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
  };

  return {
    prisma,
    tx,
    repository: new PrismaUserSessionRepository(
      prisma as unknown as PrismaService,
    ),
  };
}

/** Rebuilds the SQL of a tagged-template call. */
function sqlOf(call: unknown[]): { text: string; values: unknown[] } {
  const [strings, ...values] = call as [TemplateStringsArray, ...unknown[]];
  return { text: strings.join('$?').replace(/\s+/g, ' ').trim(), values };
}

const orderOf = (mock: jest.Mock, call = 0) =>
  mock.mock.invocationCallOrder[call];

describe('PrismaUserSessionRepository', () => {
  describe('open', () => {
    it('locks the user row only if it is active and keeps the version the login read', async () => {
      const { repository, prisma, tx } = setup();

      const result = await repository.open(session);

      expect(result.getValue()).toBe(true);
      expect(prisma.$transaction).toHaveBeenCalledWith(
        expect.any(Function),
        TRANSACTION_OPTIONS,
      );
      const { text, values } = sqlOf(tx.$queryRaw.mock.calls[0]);
      expect(text).toBe(
        'SELECT "id" FROM "users" WHERE "id" = $?::uuid AND "token_version" = $? AND "is_active" = true FOR NO KEY UPDATE',
      );
      expect(values).toEqual([USER_ID, 3]);
    });

    it('returns false without touching any session when the user changed or was deactivated', async () => {
      const { repository, tx } = setup();
      tx.$queryRaw.mockResolvedValue([]);

      const result = await repository.open(session);

      expect(result.isSuccess()).toBe(true);
      expect(result.getValue()).toBe(false);
      expect(tx.userSession.deleteMany).not.toHaveBeenCalled();
      expect(tx.userSession.create).not.toHaveBeenCalled();
    });

    it('after the lock, deletes the expired and outdated sessions of that user and then inserts', async () => {
      const { repository, tx } = setup();

      await repository.open(session);

      expect(tx.userSession.deleteMany).toHaveBeenCalledTimes(1);
      expect(tx.userSession.deleteMany).toHaveBeenCalledWith({
        where: {
          userId: USER_ID,
          OR: [{ expiresAt: { lte: NOW } }, { tokenVersion: { not: 3 } }],
        },
      });
      expect(tx.userSession.create).toHaveBeenCalledWith({ data: record });
      const steps = [
        orderOf(tx.$queryRaw),
        orderOf(tx.userSession.deleteMany),
        orderOf(tx.userSession.findMany),
        orderOf(tx.userSession.create),
      ];
      expect(steps).toEqual([...steps].sort((a, b) => a - b));
    });

    it('keeps the 4 most recently used sessions and deletes the rest before inserting the fifth', async () => {
      const { repository, tx } = setup();
      tx.userSession.findMany.mockResolvedValue([
        { id: 'old-1' },
        { id: 'old-2' },
      ]);

      await repository.open(session);

      expect(tx.userSession.findMany).toHaveBeenCalledWith({
        where: { userId: USER_ID },
        orderBy: [
          { lastUsedAt: 'desc' },
          { createdAt: 'desc' },
          { id: 'desc' },
        ],
        skip: 4,
        select: { id: true },
      });
      expect(tx.userSession.deleteMany).toHaveBeenLastCalledWith({
        where: { userId: USER_ID, id: { in: ['old-1', 'old-2'] } },
      });
      expect(orderOf(tx.userSession.deleteMany, 1)).toBeLessThan(
        orderOf(tx.userSession.create),
      );
    });
  });

  describe('findByIdAndUserId', () => {
    it('looks the session up by its id AND its user', async () => {
      const { repository, prisma } = setup();

      const result = await repository.findByIdAndUserId(
        SESSION_ID.toUpperCase(),
        USER_ID.toUpperCase(),
      );

      expect(prisma.userSession.findFirst).toHaveBeenCalledWith({
        where: { id: SESSION_ID, userId: USER_ID },
      });
      expect(result.getValue()).toEqual(UserSession.rehydrate(record));
    });

    it('returns null when there is no such session for that user', async () => {
      const { repository, prisma } = setup();
      prisma.userSession.findFirst.mockResolvedValue(null);

      const result = await repository.findByIdAndUserId(SESSION_ID, USER_ID);

      expect(result.isSuccess()).toBe(true);
      expect(result.getValue()).toBeNull();
    });

    it('reports a corrupt row as UNKNOWN instead of throwing', async () => {
      const { repository, prisma } = setup();
      prisma.userSession.findFirst.mockResolvedValue({
        ...record,
        expiresAt: null,
      });

      const result = await repository.findByIdAndUserId(SESSION_ID, USER_ID);

      expect(result.getError().code).toBe('UNKNOWN');
    });
  });

  describe('rotate', () => {
    const extended = new Date('2027-01-03T11:00:00.000Z');
    const renewed = session.renew(NEW_HASH, extended, LATER).getValue();

    it('is a single conditional UPDATE: same hash, not expired, same version, active user', async () => {
      const { repository, prisma } = setup();

      const result = await repository.rotate(renewed, HASH);

      expect(result.getValue()).toBe(true);
      expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
      const { text, values } = sqlOf(prisma.$executeRaw.mock.calls[0]);
      expect(text).toBe(
        'UPDATE "user_sessions" AS "target" ' +
          'SET "refresh_token_hash" = $?, "expires_at" = $?::timestamp, "last_used_at" = $?::timestamp ' +
          'FROM "users" AS "owner" ' +
          'WHERE "target"."id" = $?::uuid AND "target"."user_id" = $?::uuid ' +
          'AND "target"."refresh_token_hash" = $? AND "target"."expires_at" > $?::timestamp ' +
          'AND "target"."token_version" = $? AND "owner"."id" = "target"."user_id" ' +
          'AND "owner"."token_version" = "target"."token_version" AND "owner"."is_active" = true',
      );
      expect(values).toEqual([
        NEW_HASH,
        extended,
        LATER,
        SESSION_ID,
        USER_ID,
        HASH,
        LATER,
        3,
      ]);
    });

    it('returns false when another refresh won or the session was closed', async () => {
      const { repository, prisma } = setup();
      prisma.$executeRaw.mockResolvedValue(0);

      const result = await repository.rotate(renewed, HASH);

      expect(result.isSuccess()).toBe(true);
      expect(result.getValue()).toBe(false);
    });
  });

  describe('close', () => {
    it.each([
      [1, true],
      [0, false],
    ])(
      'deletes by session id AND user id (%i rows -> %s)',
      async (count, closed) => {
        const { repository, prisma } = setup();
        prisma.userSession.deleteMany.mockResolvedValue({ count });

        const result = await repository.close(SESSION_ID, USER_ID);

        expect(result.getValue()).toBe(closed);
        expect(prisma.userSession.deleteMany).toHaveBeenCalledWith({
          where: { id: SESSION_ID, userId: USER_ID },
        });
      },
    );
  });

  it.each([
    ['session id', 'nope', USER_ID],
    ['user id', SESSION_ID, ''],
    ['session id that is not a string', undefined, USER_ID],
  ])('rejects an invalid %s without querying', async (_label, id, userId) => {
    const { repository, prisma } = setup();

    const found = await repository.findByIdAndUserId(id, userId);
    const closed = await repository.close(id, userId);

    expect(found.getError().code).toBe('VALIDATION');
    expect(closed.getError().code).toBe('VALIDATION');
    expect(prisma.userSession.findFirst).not.toHaveBeenCalled();
    expect(prisma.userSession.deleteMany).not.toHaveBeenCalled();
  });

  describe('failures', () => {
    it.each(['P2028', 'P2034'])(
      'open() maps an interrupted transaction (%s) to a retryable UNAVAILABLE error',
      async (code) => {
        const { repository, prisma } = setup();
        const failure = Object.assign(new Error('transaction closed'), {
          code,
        });
        prisma.$transaction.mockRejectedValue(failure);

        const result = await repository.open(session);

        expect((result.getError() as RepositoryError).code).toBe('UNAVAILABLE');
        expect((result.getError() as RepositoryError).cause).toBe(failure);
      },
    );

    it.each([
      ['a deadlock', '40P01'],
      ['too many connections', '53300'],
    ])(
      'rotate() maps %s (%s) in the raw query to a retryable UNAVAILABLE error',
      async (_label, originalCode) => {
        const { repository, prisma } = setup();
        // Shape Prisma 7 gives to raw query failures with a driver adapter.
        const failure = new Prisma.PrismaClientKnownRequestError(
          'Raw query failed',
          {
            code: 'P2010',
            clientVersion: '7.10.0',
            meta: { driverAdapterError: { cause: { originalCode } } },
          },
        );
        prisma.$executeRaw.mockRejectedValue(failure);

        const result = await repository.rotate(session, HASH);

        expect((result.getError() as RepositoryError).code).toBe('UNAVAILABLE');
      },
    );

    it('maps Prisma errors to RepositoryError', async () => {
      const { repository, prisma, tx } = setup();
      const failure = new Error('boom');
      tx.userSession.create.mockRejectedValue(failure);
      prisma.$executeRaw.mockRejectedValue(failure);
      prisma.userSession.findFirst.mockRejectedValue(failure);
      prisma.userSession.deleteMany.mockRejectedValue(failure);

      const results = [
        await repository.open(session),
        await repository.findByIdAndUserId(SESSION_ID, USER_ID),
        await repository.rotate(session, HASH),
        await repository.close(SESSION_ID, USER_ID),
      ];

      for (const result of results) {
        expect(result.isFailure()).toBe(true);
        expect(result.getError()).toBeInstanceOf(RepositoryError);
        expect(result.getError().cause).toBe(failure);
      }
    });
  });
});
