import { createHash } from 'node:crypto';
import { FakeAppLogger } from 'src/application/shared/testing/fake-app-logger';
import { RepositoryError } from 'src/domain/errors/repository.error';
import { Result } from 'src/shared/result';
import { LogoutUseCase } from './logout.use-case';
import {
  InMemoryUserRepository,
  USER_ID,
  makeRow,
} from './testing/auth-fakes-spec';

const liveSession = (tokenVersion: number) =>
  makeRow({
    tokenVersion,
    hashedRefreshToken: createHash('sha256').update('t').digest('hex'),
    refreshTokenExpiresAt: new Date(Date.now() + 60_000),
  });

describe('LogoutUseCase', () => {
  it('revoca atómicamente: incrementa tokenVersion y borra hash y expiración', async () => {
    const repo = new InMemoryUserRepository(liveSession(1));
    const spy = jest.spyOn(repo, 'revokeAllSessions');

    const result = await new LogoutUseCase(repo, new FakeAppLogger()).execute(USER_ID, 1);

    expect(result.isSuccess()).toBe(true);
    expect(repo.row!.tokenVersion).toBe(2);
    expect(repo.row!.hashedRefreshToken).toBeNull();
    expect(repo.row!.refreshTokenExpiresAt).toBeNull();
    expect(repo.fullUpdateCalls).toBe(0);
    // Revocación condicionada a la versión del token que hace logout.
    expect(spy).toHaveBeenCalledWith(USER_ID, 1);
  });

  it('logout con versión vieja (otro dispositivo ya inició sesión): éxito sin cerrar la sesión nueva', async () => {
    const repo = new InMemoryUserRepository(liveSession(2));
    const before = { ...repo.row! };

    const result = await new LogoutUseCase(repo, new FakeAppLogger()).execute(USER_ID, 1);

    expect(result.isSuccess()).toBe(true);
    expect(repo.row).toEqual(before);
  });

  it('carrera: un login confirma entre la lectura del logout y su escritura → éxito y la sesión nueva sobrevive', async () => {
    const repo = new InMemoryUserRepository(liveSession(1));
    const newHash = createHash('sha256').update('nuevo').digest('hex');
    const realRevoke = repo.revokeAllSessions.bind(repo);
    jest
      .spyOn(repo, 'revokeAllSessions')
      .mockImplementationOnce(async (id, expected) => {
        // Login del dispositivo B: v1 → v2 con hash nuevo.
        await repo.startSession(
          USER_ID,
          1,
          newHash,
          new Date(Date.now() + 60_000),
        );
        return realRevoke(id, expected);
      });

    const result = await new LogoutUseCase(repo, new FakeAppLogger()).execute(USER_ID, 1);

    expect(result.isSuccess()).toBe(true);
    expect(repo.row!.tokenVersion).toBe(2);
    expect(repo.row!.hashedRefreshToken).toBe(newHash);
  });

  it('logout repetido con la misma versión: el segundo es idempotente', async () => {
    const repo = new InMemoryUserRepository(liveSession(1));
    const useCase = new LogoutUseCase(repo, new FakeAppLogger());

    await useCase.execute(USER_ID, 1);
    const second = await useCase.execute(USER_ID, 1);

    expect(second.isSuccess()).toBe(true);
    expect(repo.row!.tokenVersion).toBe(2);
  });

  describe('auditoría (logs)', () => {
    it('logger roto tras cerrar la sesión: el logout igual responde éxito', async () => {
      const repo = new InMemoryUserRepository(liveSession(1));
      const logger = new FakeAppLogger();
      logger.breakWith(new Error('logger roto'));

      const result = await new LogoutUseCase(repo, logger).execute(USER_ID, 1);

      expect(result.isSuccess()).toBe(true);
      expect(logger.events()).toEqual(['auth.logout.succeeded']);
    });

    it('logout que cierra la sesión vigente → info auth.logout.succeeded con sessionClosed = true', async () => {
      const repo = new InMemoryUserRepository(liveSession(1));
      const logger = new FakeAppLogger();

      await new LogoutUseCase(repo, logger).execute(USER_ID, 1);

      expect(logger.events()).toEqual(['auth.logout.succeeded']);
      const entry = logger.find('auth.logout.succeeded')!;
      expect(entry.level).toBe('info');
      expect(entry.data).toEqual({ sessionClosed: true });
    });

    it('logout idempotente (sesión ya reemplazada o revocada) → sessionClosed = false', async () => {
      const repo = new InMemoryUserRepository(liveSession(2));
      const logger = new FakeAppLogger();

      await new LogoutUseCase(repo, logger).execute(USER_ID, 1);

      expect(logger.events()).toEqual(['auth.logout.succeeded']);
      expect(logger.find('auth.logout.succeeded')!.data).toEqual({
        sessionClosed: false,
      });
    });

    it('carrera perdida contra un login (CAS sin filas) → sessionClosed = false', async () => {
      const repo = new InMemoryUserRepository(liveSession(1));
      const logger = new FakeAppLogger();
      const realRevoke = repo.revokeAllSessions.bind(repo);
      repo.revokeAllSessions = async (id, expected) => {
        await repo.startSession(
          USER_ID,
          1,
          'f'.repeat(64),
          new Date(Date.now() + 60_000),
        );
        return realRevoke(id, expected);
      };

      await new LogoutUseCase(repo, logger).execute(USER_ID, 1);

      expect(logger.find('auth.logout.succeeded')!.data).toEqual({
        sessionClosed: false,
      });
    });

    it('fallo de BD o usuario inexistente → sin auth.logout.succeeded', async () => {
      const repo = new InMemoryUserRepository(liveSession(1));
      const logger = new FakeAppLogger();
      repo.revokeAllSessions = async () =>
        Result.fail(RepositoryError.unavailable('BD caída'));

      const failed = await new LogoutUseCase(repo, logger).execute(USER_ID, 1);
      const missing = await new LogoutUseCase(
        new InMemoryUserRepository(null),
        logger,
      ).execute(USER_ID, 1);

      expect(failed.isFailure()).toBe(true);
      expect(missing.isFailure()).toBe(true);
      expect(logger.entries).toEqual([]);
    });
  });
});
