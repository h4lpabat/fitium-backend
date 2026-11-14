import { createHash } from 'node:crypto';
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

    const result = await new LogoutUseCase(repo).execute(USER_ID, 1);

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

    const result = await new LogoutUseCase(repo).execute(USER_ID, 1);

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

    const result = await new LogoutUseCase(repo).execute(USER_ID, 1);

    expect(result.isSuccess()).toBe(true);
    expect(repo.row!.tokenVersion).toBe(2);
    expect(repo.row!.hashedRefreshToken).toBe(newHash);
  });

  it('logout repetido con la misma versión: el segundo es idempotente', async () => {
    const repo = new InMemoryUserRepository(liveSession(1));
    const useCase = new LogoutUseCase(repo);

    await useCase.execute(USER_ID, 1);
    const second = await useCase.execute(USER_ID, 1);

    expect(second.isSuccess()).toBe(true);
    expect(repo.row!.tokenVersion).toBe(2);
  });
});
