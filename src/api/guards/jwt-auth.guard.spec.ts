import { FakeAppLogger } from 'src/application/shared/testing/fake-app-logger';
import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ApplicationError } from 'src/application/errors/application.error';
import { AuthErrorCode } from 'src/application/errors/error-codes';
import { LoginUseCase } from 'src/application/use-cases/auth/login.use-case';
import {
  FakeTokenService,
  InMemoryUserRepository,
  OTHER_USER_ID,
  USER_ID,
  UserRow,
  makeRow,
} from 'src/application/use-cases/auth/testing/auth-fakes-spec';
import { RepositoryError } from 'src/domain/errors/repository.error';
import { PasswordHasher } from 'src/domain/services/password-hasher.service';
import { Result } from 'src/shared/result';
import { PrismaUserRepository } from 'src/infrastructure/persistence/prisma/prisma-user.repository';
import { JwtAuthGuard } from './jwt-auth.guard';

class AcceptingHasher implements PasswordHasher {
  async hash(password: string): Promise<string> {
    return `$2b$10$fakehashfakehashfakehash${password.length}`;
  }

  async compare(): Promise<boolean> {
    return true;
  }
}

function contextWithBearer(token: string): ExecutionContext {
  const request = { headers: { authorization: `Bearer ${token}` } };
  return {
    getHandler: () => undefined,
    getClass: () => undefined,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

describe('JwtAuthGuard (una sola sesión activa)', () => {
  it('tras un segundo login, el access token del dispositivo anterior se rechaza', async () => {
    const tokens = new FakeTokenService();
    const repo = new InMemoryUserRepository(makeRow({ tokenVersion: 2 }));
    const login = new LoginUseCase(
      repo,
      new AcceptingHasher(),
      tokens,
      new FakeAppLogger(),
      'clave-huella-spec',
    );
    const reflector = {
      getAllAndOverride: () => false,
    } as unknown as Reflector;
    const guard = new JwtAuthGuard(
      tokens,
      reflector,
      repo as unknown as PrismaUserRepository,
      new FakeAppLogger(),
    );
    const credentials = { email: 'ana@example.com', password: 'x' };

    const deviceA = (await login.execute(credentials)).getValue();
    await expect(
      guard.canActivate(contextWithBearer(deviceA.accessToken)),
    ).resolves.toBe(true);

    const deviceB = (await login.execute(credentials)).getValue();

    const rejection = await guard
      .canActivate(contextWithBearer(deviceA.accessToken))
      .catch((error: unknown) => error);
    expect(rejection).toBeInstanceOf(ApplicationError);
    expect((rejection as ApplicationError).kind).toBe('UNAUTHORIZED');
    expect((rejection as ApplicationError).code).toBe(
      AuthErrorCode.INVALID_TOKEN,
    );

    await expect(
      guard.canActivate(contextWithBearer(deviceB.accessToken)),
    ).resolves.toBe(true);
  });
});

describe('JwtAuthGuard: auditoría (logs)', () => {
  const reflector = {
    getAllAndOverride: () => false,
  } as unknown as Reflector;

  function setup(row: UserRow) {
    const tokens = new FakeTokenService();
    const repo = new InMemoryUserRepository(row);
    const logger = new FakeAppLogger();
    const guard = new JwtAuthGuard(
      tokens,
      reflector,
      repo as unknown as PrismaUserRepository,
      logger,
    );
    return { tokens, repo, logger, guard };
  }

  /** Access token válido en firma para `sub`/versión dados. */
  function accessFor(
    tokens: FakeTokenService,
    sub = USER_ID,
    tokenVersion = 3,
  ): string {
    return tokens.generateAccessToken({ sub, name: 'Ana Pérez', tokenVersion });
  }

  function liveRow(overrides: Partial<UserRow> = {}): UserRow {
    return makeRow({
      tokenVersion: 3,
      hashedRefreshToken: 'a'.repeat(64),
      refreshTokenExpiresAt: new Date(Date.now() + 60_000),
      ...overrides,
    });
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

  it('sesión de refresh caducada con access aún vigente → 401 sin eventos (no es un rechazo de seguridad)', async () => {
    const { tokens, logger, guard } = setup(
      liveRow({ refreshTokenExpiresAt: new Date(Date.now() - 1000) }),
    );

    await expect(
      guard.canActivate(contextWithBearer(accessFor(tokens))),
    ).rejects.toThrow(ApplicationError);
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
