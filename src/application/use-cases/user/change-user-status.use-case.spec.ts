import { FakeAppLogger } from 'src/application/shared/testing/fake-app-logger';
import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtAuthGuard } from 'src/api/guards/jwt-auth.guard';
import { toHttp } from 'src/api/interceptors/to-http.testspec';
import { ApplicationError } from 'src/application/errors/application.error';
import {
  AuthErrorCode,
  UserErrorCode,
} from 'src/application/errors/error-codes';
import { LoginUseCase } from 'src/application/use-cases/auth/login.use-case';
import { RefreshTokenUseCase } from 'src/application/use-cases/auth/refresh-token.use-case';
import {
  FakeTokenService,
  InMemoryUserRepository,
  InMemoryUserSessionRepository,
  OTHER_USER_ID,
  USER_ID,
  makeRow,
} from 'src/application/use-cases/auth/testing/auth-fakes-spec';
import { RepositoryError } from 'src/domain/errors/repository.error';
import { DeactivateUserOutcome } from 'src/domain/repositories/user.repository';
import { PasswordHasher } from 'src/domain/services/password-hasher.service';
import { PrismaUserRepository } from 'src/infrastructure/persistence/prisma/prisma-user.repository';
import { PrismaUserSessionRepository } from 'src/infrastructure/persistence/prisma/prisma-user-session.repository';
import { Result } from 'src/shared/result';
import { ChangeUserStatusUseCase } from './change-user-status.use-case';

/** USER_ID es el usuario objetivo; ADMIN_ID el que hace la petición. */
const ADMIN_ID = OTHER_USER_ID;
const MISSING_ID = '99999999-9999-4999-8999-999999999999';
const credentials = { email: 'ana@example.com', password: 'x' };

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

function setup(
  target = makeRow({ tokenVersion: 4 }),
  admin = makeRow({ id: ADMIN_ID, email: 'admin@example.com' }),
) {
  const tokens = new FakeTokenService();
  const repo = new InMemoryUserRepository(target, admin ? [admin] : []);
  const sessions = new InMemoryUserSessionRepository(repo);
  const logger = new FakeAppLogger();
  const useCase = new ChangeUserStatusUseCase(repo, logger);
  const login = new LoginUseCase(
    repo,
    sessions,
    new AcceptingHasher(),
    tokens,
    new FakeAppLogger(),
    'clave-huella-spec',
  );
  const refresh = new RefreshTokenUseCase(
    repo,
    sessions,
    tokens,
    new FakeAppLogger(),
  );
  const guard = new JwtAuthGuard(
    tokens,
    { getAllAndOverride: () => false } as unknown as Reflector,
    repo as unknown as PrismaUserRepository,
    sessions as unknown as PrismaUserSessionRepository,
    new FakeAppLogger(),
  );
  const deactivate = (targetUserId = USER_ID, actorUserId = ADMIN_ID) =>
    useCase.execute({ targetUserId, actorUserId, isActive: false });
  const activate = (targetUserId = USER_ID, actorUserId = ADMIN_ID) =>
    useCase.execute({ targetUserId, actorUserId, isActive: true });

  return {
    tokens,
    repo,
    sessions,
    logger,
    useCase,
    login,
    refresh,
    guard,
    deactivate,
    activate,
  };
}

async function rejectionOf(
  promise: Promise<unknown>,
): Promise<ApplicationError> {
  const error = await promise.then(
    () => {
      throw new Error('se esperaba un rechazo');
    },
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(ApplicationError);
  return error as ApplicationError;
}

describe('ChangeUserStatusUseCase', () => {
  describe('desactivar', () => {
    it('desactiva y revoca en la misma operación: tokenVersion + 1, hash y expiración a null', async () => {
      const { repo, deactivate } = setup(
        makeRow({
          tokenVersion: 4,
          hashedRefreshToken: 'a'.repeat(64),
          refreshTokenExpiresAt: new Date(Date.now() + 60_000),
        }),
      );
      const spy = jest.spyOn(repo, 'deactivateAndRevokeSessions');

      const result = await deactivate();

      expect(result.isSuccess()).toBe(true);
      expect(repo.row).toMatchObject({
        isActive: false,
        tokenVersion: 5,
        hashedRefreshToken: null,
        refreshTokenExpiresAt: null,
      });
      // Una sola escritura (no updateStatus + revocación por separado).
      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy).toHaveBeenCalledWith(USER_ID, ADMIN_ID);
      expect(repo.updateStatusCalls).toBe(0);
      expect(repo.fullUpdateCalls).toBe(0);
    });

    it('tras desactivar, el access y el refresh de la sesión previa se rechazan', async () => {
      const { login, guard, refresh, deactivate } = setup();
      const session = (await login.execute(credentials)).getValue();

      await deactivate();

      const guardError = await rejectionOf(
        guard.canActivate(contextWithBearer(session.accessToken)),
      );
      expect(guardError.code).toBe(AuthErrorCode.INACTIVE_ACCOUNT);
      const refreshResult = await refresh.execute({
        refreshToken: session.refreshToken,
      });
      expect(refreshResult.getError().code).toBe(
        AuthErrorCode.INACTIVE_ACCOUNT,
      );
    });

    it('usuario inexistente → 404 USER_NOT_FOUND', async () => {
      const { deactivate } = setup();

      const result = await deactivate(MISSING_ID);

      const http = toHttp(result.getError());
      expect(http.status).toBe(404);
      expect(http.body.code).toBe(UserErrorCode.NOT_FOUND);
    });

    it('ya inactivo → 409 ALREADY_INACTIVE sin escribir', async () => {
      const { repo, deactivate } = setup(
        makeRow({ isActive: false, tokenVersion: 4 }),
      );
      const spy = jest.spyOn(repo, 'deactivateAndRevokeSessions');

      const result = await deactivate();

      const http = toHttp(result.getError());
      expect(http.status).toBe(409);
      expect(http.body.code).toBe('ALREADY_INACTIVE');
      expect(spy).not.toHaveBeenCalled();
      expect(repo.row!.tokenVersion).toBe(4);
    });

    it('auto-desactivación → 409 USER_CANNOT_DEACTIVATE_SELF (también con el UUID en mayúsculas)', async () => {
      const { repo, deactivate } = setup();

      for (const target of [USER_ID, USER_ID.toUpperCase()]) {
        const result = await deactivate(target, USER_ID);

        const http = toHttp(result.getError());
        expect(http.status).toBe(409);
        expect(http.body.code).toBe(UserErrorCode.CANNOT_DEACTIVATE_SELF);
      }
      expect(repo.row!.isActive).toBe(true);
    });

    it('el repositorio también rechaza la auto-desactivación (defensa en profundidad)', async () => {
      const { repo } = setup();

      const outcome = await repo.deactivateAndRevokeSessions(
        USER_ID,
        USER_ID.toUpperCase(),
      );

      expect(outcome.getValue()).toBe('SELF');
      expect(repo.row!.isActive).toBe(true);
    });

    it('último usuario activo → 409 USER_LAST_ACTIVE_USER', async () => {
      // El objetivo es el único activo (el actor ya fue desactivado).
      const { repo, deactivate } = setup(
        makeRow({ tokenVersion: 4 }),
        makeRow({ id: ADMIN_ID, email: 'admin@example.com', isActive: false }),
      );

      const result = await deactivate();

      const http = toHttp(result.getError());
      expect(http.status).toBe(409);
      expect(http.body.code).toBe(UserErrorCode.LAST_ACTIVE_USER);
      expect(repo.row).toMatchObject({ isActive: true, tokenVersion: 4 });
    });

    it('dos administradores que se desactivan mutuamente (serializados por el bloqueo): el segundo → 409 último activo', async () => {
      const { repo, useCase } = setup();

      const first = await useCase.execute({
        targetUserId: USER_ID,
        actorUserId: ADMIN_ID,
        isActive: false,
      });
      // El segundo pasó el guard antes de ser desactivado.
      const second = await useCase.execute({
        targetUserId: ADMIN_ID,
        actorUserId: USER_ID,
        isActive: false,
      });

      expect(first.isSuccess()).toBe(true);
      const http = toHttp(second.getError());
      expect(http.status).toBe(409);
      expect(http.body.code).toBe(UserErrorCode.LAST_ACTIVE_USER);
      expect(repo.others[0].isActive).toBe(true);
    });

    it('actor desactivado en paralelo (quedan otros activos) → 403 INACTIVE_ACCOUNT', async () => {
      const THIRD_ID = '33333333-3333-4333-8333-333333333333';
      const { repo, useCase } = setup();
      repo.others.push(makeRow({ id: THIRD_ID, email: 'c@example.com' }));

      await useCase.execute({
        targetUserId: USER_ID,
        actorUserId: ADMIN_ID,
        isActive: false,
      });
      const late = await useCase.execute({
        targetUserId: THIRD_ID,
        actorUserId: USER_ID,
        isActive: false,
      });

      const http = toHttp(late.getError());
      expect(http.status).toBe(403);
      expect(http.body.code).toBe(AuthErrorCode.INACTIVE_ACCOUNT);
      expect(repo.others[1].isActive).toBe(true);
    });

    it('tokenVersion en el tope → 409 INVALID_STATE sin escribir', async () => {
      const { repo, deactivate } = setup(
        makeRow({ tokenVersion: 2_147_483_647 }),
      );

      const result = await deactivate();

      expect(toHttp(result.getError()).status).toBe(409);
      expect(result.getError().code).toBe('INVALID_STATE');
      expect(repo.row!.isActive).toBe(true);
    });
  });

  describe('activar', () => {
    it('reactiva de verdad (antes alternaba/desactivaba siempre)', async () => {
      const { repo, activate } = setup(
        makeRow({ isActive: false, tokenVersion: 7 }),
      );

      const result = await activate();

      expect(result.isSuccess()).toBe(true);
      expect(repo.row!.isActive).toBe(true);
      // No restaura sesiones: la versión sube y no hay hash.
      expect(repo.row!.tokenVersion).toBe(8);
      expect(repo.row!.hashedRefreshToken).toBeNull();
      expect(repo.updateStatusCalls).toBe(0);
    });

    it('ya activo → 409 ALREADY_ACTIVE sin escribir', async () => {
      const { repo, activate } = setup();
      const spy = jest.spyOn(repo, 'activateAndRevokeSessions');

      const result = await activate();

      const http = toHttp(result.getError());
      expect(http.status).toBe(409);
      expect(http.body.code).toBe('ALREADY_ACTIVE');
      expect(spy).not.toHaveBeenCalled();
    });

    it('inexistente → 404', async () => {
      const { activate } = setup();

      const result = await activate(MISSING_ID);

      expect(toHttp(result.getError()).status).toBe(404);
    });

    it('activación concurrente que pierde la carrera (count 0) → 409 ALREADY_ACTIVE', async () => {
      const { repo, activate } = setup(makeRow({ isActive: false }));
      jest
        .spyOn(repo, 'activateAndRevokeSessions')
        .mockResolvedValueOnce(
          (await import('src/shared/result')).Result.ok(false),
        );

      const result = await activate();

      expect(result.getError().code).toBe(UserErrorCode.ALREADY_ACTIVE);
      expect(toHttp(result.getError()).status).toBe(409);
    });

    it('desactivar → reactivar: el access y el refresh anteriores NO reviven', async () => {
      const { login, guard, refresh, deactivate, activate } = setup();
      const session = (await login.execute(credentials)).getValue();

      expect((await deactivate()).isSuccess()).toBe(true);
      expect((await activate()).isSuccess()).toBe(true);

      const guardError = await rejectionOf(
        guard.canActivate(contextWithBearer(session.accessToken)),
      );
      expect(guardError.kind).toBe('UNAUTHORIZED');
      expect(guardError.code).toBe(AuthErrorCode.INVALID_TOKEN);

      const refreshResult = await refresh.execute({
        refreshToken: session.refreshToken,
      });
      expect(refreshResult.getError().code).toBe(AuthErrorCode.SESSION_REVOKED);

      // Un login nuevo sí funciona.
      const fresh = (await login.execute(credentials)).getValue();
      await expect(
        guard.canActivate(contextWithBearer(fresh.accessToken)),
      ).resolves.toBe(true);
    });

    it('usuario desactivado con el antiguo updateStatus (sesión intacta): reactivar tampoco la revive', async () => {
      const { repo, login, guard, refresh, activate } = setup(
        makeRow({ tokenVersion: 4 }),
      );
      const session = (await login.execute(credentials)).getValue();
      // Estado heredado: isActive=false pero versión y hash sin tocar.
      repo.row!.isActive = false;

      expect((await activate()).isSuccess()).toBe(true);

      const guardError = await rejectionOf(
        guard.canActivate(contextWithBearer(session.accessToken)),
      );
      expect(guardError.code).toBe(AuthErrorCode.INVALID_TOKEN);
      const refreshResult = await refresh.execute({
        refreshToken: session.refreshToken,
      });
      expect(refreshResult.isFailure()).toBe(true);
    });
  });

  describe('login concurrente con la desactivación', () => {
    it('a deactivation that commits between the read and the write of the login: the login fails and leaves no session', async () => {
      const { repo, sessions, login, deactivate, activate } = setup();
      sessions.beforeOpen = async () => {
        sessions.beforeOpen = undefined;
        expect((await deactivate()).isSuccess()).toBe(true);
      };

      const result = await login.execute(credentials);

      expect(result.isFailure()).toBe(true);
      expect(result.getError().code).toBe(AuthErrorCode.SESSION_REVOKED);
      expect(repo.row!.isActive).toBe(false);
      expect(sessions.rows.size).toBe(0);

      // Not even activating the user again brings a session back.
      await activate();
      expect(sessions.rows.size).toBe(0);
    });

    it('el login confirma antes que la desactivación: su sesión queda revocada', async () => {
      const { repo, login, guard, deactivate, activate } = setup();
      const session = (await login.execute(credentials)).getValue();
      const versionAfterLogin = repo.row!.tokenVersion;

      await deactivate();
      await activate();

      expect(repo.row!.tokenVersion).toBe(versionAfterLogin + 2);
      expect(repo.row!.hashedRefreshToken).toBeNull();
      await expect(
        guard.canActivate(contextWithBearer(session.accessToken)),
      ).rejects.toBeInstanceOf(ApplicationError);
    });

    it('login después de la desactivación → 403 INACTIVE_ACCOUNT', async () => {
      const { login, deactivate } = setup();
      await deactivate();

      const result = await login.execute(credentials);

      expect(result.getError().code).toBe(AuthErrorCode.INACTIVE_ACCOUNT);
    });

    it('opening a session requires an active user even if the version did not change', async () => {
      const { repo, sessions, login } = setup();
      // Inactive without a version change (e.g. the old updateStatus).
      sessions.beforeOpen = () => {
        repo.row!.isActive = false;
      };

      const result = await login.execute(credentials);

      expect(result.isFailure()).toBe(true);
      expect(sessions.rows.size).toBe(0);
      expect(repo.row!.tokenVersion).toBe(4);
    });

    it('rotating a session requires an active user even if version and hash match', async () => {
      const { repo, sessions, login } = setup();
      await login.execute(credentials);
      const [stored] = sessions.rows.values();
      repo.row!.isActive = false;

      const rotated = await sessions.rotate(
        stored.renew('b'.repeat(64), new Date(Date.now() + 60_000)).getValue(),
        stored.refreshTokenHash,
      );

      expect(rotated.getValue()).toBe(false);
      expect(sessions.rows.get(stored.id)).toBe(stored);
    });
  });

  describe('auditoría (logs)', () => {
    it('logger roto tras desactivar: el cambio igual responde éxito', async () => {
      const { logger, deactivate } = setup();
      logger.breakWith(new Error('logger roto'));

      const result = await deactivate();

      expect(result.isSuccess()).toBe(true);
      expect(logger.events()).toEqual(['user.status.changed']);
    });

    it('desactivar → info user.status.changed active → inactive con el id canónico', async () => {
      const { logger, deactivate } = setup();

      const result = await deactivate(USER_ID.toUpperCase());

      expect(result.isSuccess()).toBe(true);
      expect(logger.events()).toEqual(['user.status.changed']);
      const entry = logger.find('user.status.changed')!;
      expect(entry.level).toBe('info');
      expect(entry.data).toEqual({
        targetUserId: USER_ID,
        from: 'active',
        to: 'inactive',
      });
    });

    it('activar → info user.status.changed inactive → active', async () => {
      const { logger, activate } = setup(makeRow({ isActive: false }));

      const result = await activate();

      expect(result.isSuccess()).toBe(true);
      expect(logger.events()).toEqual(['user.status.changed']);
      expect(logger.find('user.status.changed')!.data).toEqual({
        targetUserId: USER_ID,
        from: 'inactive',
        to: 'active',
      });
    });

    it.each([
      [
        'auto-desactivación (chequeo previo)',
        'self_deactivation',
        async (s: ReturnType<typeof setup>) => s.deactivate(USER_ID, USER_ID),
      ],
      [
        'auto-desactivación (detectada por el repositorio)',
        'self_deactivation',
        async (s: ReturnType<typeof setup>) => {
          s.repo.deactivateAndRevokeSessions = async () =>
            Result.ok<DeactivateUserOutcome, RepositoryError>('SELF');
          return s.deactivate();
        },
      ],
      [
        'último usuario activo',
        'last_active_user',
        async (s: ReturnType<typeof setup>) => {
          s.repo.others[0].isActive = false;
          return s.deactivate();
        },
      ],
      [
        'actor desactivado en paralelo',
        'actor_inactive',
        async (s: ReturnType<typeof setup>) => {
          s.repo.deactivateAndRevokeSessions = async () =>
            Result.ok<DeactivateUserOutcome, RepositoryError>('ACTOR_INACTIVE');
          return s.deactivate();
        },
      ],
    ])(
      '%s → warn user.status.change_rejected (%s) y sin user.status.changed',
      async (_label, reason, act) => {
        const s = setup();

        const result = await act(s);

        expect(result.isFailure()).toBe(true);
        expect(s.logger.events()).toEqual(['user.status.change_rejected']);
        const entry = s.logger.find('user.status.change_rejected')!;
        expect(entry.level).toBe('warn');
        expect(entry.data).toEqual({ targetUserId: USER_ID, reason });
      },
    );

    it.each([
      [
        'usuario inexistente',
        async (s: ReturnType<typeof setup>) => s.deactivate(MISSING_ID),
      ],
      [
        'ya inactivo',
        async (s: ReturnType<typeof setup>) => {
          s.repo.row!.isActive = false;
          return s.deactivate();
        },
      ],
      ['ya activo', async (s: ReturnType<typeof setup>) => s.activate()],
      [
        'activación concurrente que pierde la carrera',
        async (s: ReturnType<typeof setup>) => {
          s.repo.row!.isActive = false;
          s.repo.activateAndRevokeSessions = async () => Result.ok(false);
          return s.activate();
        },
      ],
      [
        'fallo de BD al desactivar',
        async (s: ReturnType<typeof setup>) => {
          s.repo.deactivateAndRevokeSessions = async () =>
            Result.fail(RepositoryError.unavailable('BD caída'));
          return s.deactivate();
        },
      ],
      [
        'fallo de BD al activar',
        async (s: ReturnType<typeof setup>) => {
          s.repo.row!.isActive = false;
          s.repo.activateAndRevokeSessions = async () =>
            Result.fail(RepositoryError.unavailable('BD caída'));
          return s.activate();
        },
      ],
    ])('%s → sin eventos', async (_label, act) => {
      const s = setup();

      const result = await act(s);

      expect(result.isFailure()).toBe(true);
      expect(s.logger.entries).toEqual([]);
    });
  });
});
