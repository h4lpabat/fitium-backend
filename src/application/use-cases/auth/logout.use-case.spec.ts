import { createHash } from 'node:crypto';
import { LogoutUseCase } from './logout.use-case';
import {
  InMemoryUserRepository,
  USER_ID,
  makeRow,
} from './testing/auth-fakes-spec';

describe('LogoutUseCase', () => {
  it('revoca atómicamente: incrementa tokenVersion y borra hash y expiración', async () => {
    const repo = new InMemoryUserRepository(
      makeRow({
        tokenVersion: 1,
        hashedRefreshToken: createHash('sha256').update('t').digest('hex'),
        refreshTokenExpiresAt: new Date(Date.now() + 60_000),
      }),
    );

    const result = await new LogoutUseCase(repo).execute(USER_ID);

    expect(result.isSuccess()).toBe(true);
    expect(repo.row!.tokenVersion).toBe(2);
    expect(repo.row!.hashedRefreshToken).toBeNull();
    expect(repo.row!.refreshTokenExpiresAt).toBeNull();
    expect(repo.fullUpdateCalls).toBe(0);
  });
});
