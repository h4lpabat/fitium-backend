import { FakeAppLogger } from 'src/application/shared/testing/fake-app-logger';
import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ApplicationError } from 'src/application/errors/application.error';
import { AuthErrorCode } from 'src/application/errors/error-codes';
import {
  FakeTokenService,
  InMemoryUserRepository,
  InMemoryUserSessionRepository,
  OTHER_USER_ID,
  SESSION_ID,
  USER_ID,
  UserRow,
  makeRow,
  makeSession,
} from 'src/application/use-cases/auth/testing/auth-fakes-spec';
import { RepositoryError } from 'src/domain/errors/repository.error';
import { Result } from 'src/shared/result';
import { PrismaUserRepository } from 'src/infrastructure/persistence/prisma/prisma-user.repository';
import { PrismaUserSessionRepository } from 'src/infrastructure/persistence/prisma/prisma-user-session.repository';
import { JwtAuthGuard } from './jwt-auth.guard';

function contextWithBearer(token: string): ExecutionContext {
  const request = { headers: { authorization: `Bearer ${token}` } };
  return {
    getHandler: () => undefined,
    getClass: () => undefined,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

describe('JwtAuthGuard: auditoría (logs)', () => {
  const reflector = {
    getAllAndOverride: () => false,
  } as unknown as Reflector;

  function setup(row: UserRow) {
    const tokens = new FakeTokenService();
    const repo = new InMemoryUserRepository(row);
    const sessions = new InMemoryUserSessionRepository(repo);
    sessions.seed(makeSession({ tokenVersion: 3 }));
    const logger = new FakeAppLogger();
    const guard = new JwtAuthGuard(
      tokens,
      reflector,
      repo as unknown as PrismaUserRepository,
      sessions as unknown as PrismaUserSessionRepository,
      logger,
    );
    return { tokens, repo, sessions, logger, guard };
  }

  /** Access token válido en firma para `sub`/versión dados. */
  function accessFor(
    tokens: FakeTokenService,
    sub = USER_ID,
    tokenVersion = 3,
  ): string {
    return tokens.generateAccessToken({
      sub,
      name: 'Ana Pérez',
      tokenVersion,
      sessionId: SESSION_ID,
    });
  }

  function liveRow(overrides: Partial<UserRow> = {}): UserRow {
    return makeRow({ tokenVersion: 3, ...overrides });
  }

  it('acceso válido → sin eventos', async () => {
    const { tokens, logger, guard } = setup(liveRow());

    await expect(
      guard.canActivate(contextWithBearer(accessFor(tokens))),
    ).resolves.toBe(true);
    expect(logger.entries).toEqual([]);
  });

  it('logger roto: el rechazo sigue siendo el 401 de la aplicación (no un error del logger)', async () => {
    const { tokens, logger, guard } = setup(liveRow({ tokenVersion: 4 }));
    logger.breakWith(new Error('logger roto'));
    const token = accessFor(tokens, USER_ID, 3);

    await expect(guard.canActivate(contextWithBearer(token))).rejects.toThrow(
      ApplicationError,
    );
    expect(logger.events()).toEqual(['auth.access.rejected']);
  });

  it('sesión revocada (tokenVersion distinta) → warn auth.access.rejected session_revoked', async () => {
    const { tokens, logger, guard } = setup(liveRow({ tokenVersion: 4 }));
    const token = accessFor(tokens, USER_ID, 3);

    await expect(guard.canActivate(contextWithBearer(token))).rejects.toThrow(
      ApplicationError,
    );

    expect(logger.events()).toEqual(['auth.access.rejected']);
    const entry = logger.find('auth.access.rejected')!;
    expect(entry.level).toBe('warn');
    expect(entry.data).toEqual({ userId: USER_ID, reason: 'session_revoked' });
    expect(JSON.stringify(logger.entries)).not.toContain(token);
  });

  it('usuario desactivado con token válido → warn auth.access.rejected inactive_user', async () => {
    const { tokens, logger, guard } = setup(liveRow({ isActive: false }));

    await expect(
      guard.canActivate(contextWithBearer(accessFor(tokens))),
    ).rejects.toThrow(ApplicationError);

    expect(logger.events()).toEqual(['auth.access.rejected']);
    expect(logger.find('auth.access.rejected')!.level).toBe('warn');
    expect(logger.find('auth.access.rejected')!.data).toEqual({
      userId: USER_ID,
      reason: 'inactive_user',
    });
  });

  it('usuario inexistente con token válido → warn auth.access.rejected user_not_found', async () => {
    const { tokens, logger, guard } = setup(liveRow());

    await expect(
      guard.canActivate(contextWithBearer(accessFor(tokens, OTHER_USER_ID))),
    ).rejects.toThrow(ApplicationError);

    expect(logger.events()).toEqual(['auth.access.rejected']);
    expect(logger.find('auth.access.rejected')!.data).toEqual({
      userId: OTHER_USER_ID,
      reason: 'user_not_found',
    });
  });

  it.each([
    ['sin cabecera', { headers: {} }],
    ['esquema no Bearer', { headers: { authorization: 'Basic abc' } }],
    ['token mal formado', { headers: { authorization: 'Bearer basura' } }],
  ])(
    '%s → 401 sin eventos (ruido: el 401 ya está en el log de acceso)',
    async (_label, request) => {
      const { logger, guard } = setup(liveRow());
      const context = {
        getHandler: () => undefined,
        getClass: () => undefined,
        switchToHttp: () => ({ getRequest: () => request }),
      } as unknown as ExecutionContext;

      await expect(guard.canActivate(context)).rejects.toThrow(
        ApplicationError,
      );
      expect(logger.entries).toEqual([]);
    },
  );

  it('expired session with an access token still valid -> 401 without events (not a security rejection)', async () => {
    const { tokens, sessions, logger, guard } = setup(liveRow());
    sessions.seed(
      makeSession({ tokenVersion: 3, expiresAt: new Date(Date.now() - 1000) }),
    );

    await expect(
      guard.canActivate(contextWithBearer(accessFor(tokens))),
    ).rejects.toMatchObject({
      kind: 'UNAUTHORIZED',
      code: AuthErrorCode.TOKEN_EXPIRED,
    });
    expect(logger.entries).toEqual([]);
  });

  it.each([
    [
      'closed (logout or eviction)',
      (sessions: InMemoryUserSessionRepository) => sessions.rows.clear(),
    ],
    [
      'of another user',
      (sessions: InMemoryUserSessionRepository) =>
        sessions.seed(makeSession({ tokenVersion: 3, userId: OTHER_USER_ID })),
    ],
    [
      'of an older token version',
      (sessions: InMemoryUserSessionRepository) =>
        sessions.seed(makeSession({ tokenVersion: 2 })),
    ],
  ])(
    'session %s -> 401 INVALID_TOKEN and warn session_revoked',
    async (_label, arrange) => {
      const { tokens, sessions, logger, guard } = setup(liveRow());
      arrange(sessions);

      await expect(
        guard.canActivate(contextWithBearer(accessFor(tokens))),
      ).rejects.toMatchObject({
        kind: 'UNAUTHORIZED',
        code: AuthErrorCode.INVALID_TOKEN,
      });

      expect(logger.events()).toEqual(['auth.access.rejected']);
      const entry = logger.find('auth.access.rejected')!;
      expect(entry.level).toBe('warn');
      expect(entry.data).toEqual({
        userId: USER_ID,
        reason: 'session_revoked',
      });
    },
  );

  it('ignores the legacy refresh columns of the user row', async () => {
    const { tokens, guard } = setup(
      liveRow({ refreshTokenExpiresAt: new Date(Date.now() - 1000) }),
    );

    await expect(
      guard.canActivate(contextWithBearer(accessFor(tokens))),
    ).resolves.toBe(true);
  });

  it('database failure while reading the session -> 503 without auth.access.rejected', async () => {
    const { tokens, sessions, logger, guard } = setup(liveRow());
    sessions.findByIdAndUserId = async () =>
      Result.fail(RepositoryError.unavailable('database down'));

    await expect(
      guard.canActivate(contextWithBearer(accessFor(tokens))),
    ).rejects.toMatchObject({ kind: 'INFRASTRUCTURE' });
    expect(logger.entries).toEqual([]);
  });

  it('fallo de BD → sin auth.access.rejected (el 5xx lo registra el filtro)', async () => {
    const { tokens, repo, logger, guard } = setup(liveRow());
    repo.findById = async () =>
      Result.fail(RepositoryError.unavailable('BD caída'));

    await expect(
      guard.canActivate(contextWithBearer(accessFor(tokens))),
    ).rejects.toThrow(ApplicationError);
    expect(logger.entries).toEqual([]);
  });
});
