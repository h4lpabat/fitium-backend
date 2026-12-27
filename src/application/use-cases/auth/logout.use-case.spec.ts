import { FakeAppLogger } from 'src/application/shared/testing/fake-app-logger';
import { RepositoryError } from 'src/domain/errors/repository.error';
import { Result } from 'src/shared/result';
import { LogoutUseCase } from './logout.use-case';
import {
  InMemoryUserRepository,
  InMemoryUserSessionRepository,
  OTHER_SESSION_ID,
  OTHER_USER_ID,
  SESSION_ID,
  USER_ID,
  makeRow,
  makeSession,
} from './testing/auth-fakes-spec';

describe('LogoutUseCase', () => {
  let users: InMemoryUserRepository;
  let sessions: InMemoryUserSessionRepository;
  let logger: FakeAppLogger;
  let useCase: LogoutUseCase;

  beforeEach(() => {
    users = new InMemoryUserRepository(makeRow({ tokenVersion: 1 }));
    sessions = new InMemoryUserSessionRepository(users);
    sessions.seed(
      makeSession({ tokenVersion: 1 }),
      makeSession({ id: OTHER_SESSION_ID, tokenVersion: 1 }),
    );
    logger = new FakeAppLogger();
    useCase = new LogoutUseCase(sessions, logger);
  });

  it('closes only the session of the access token: other devices and the token version stay the same', async () => {
    const result = await useCase.execute(USER_ID, SESSION_ID);

    expect(result.isSuccess()).toBe(true);
    expect([...sessions.rows.keys()]).toEqual([OTHER_SESSION_ID]);
    expect(users.row!.tokenVersion).toBe(1);
    expect(users.fullUpdateCalls).toBe(0);
  });

  it('is idempotent: repeating the logout succeeds and closes nothing else', async () => {
    await useCase.execute(USER_ID, SESSION_ID);

    const second = await useCase.execute(USER_ID, SESSION_ID);

    expect(second.isSuccess()).toBe(true);
    expect([...sessions.rows.keys()]).toEqual([OTHER_SESSION_ID]);
  });

  it('does not close a session that belongs to another user', async () => {
    const result = await useCase.execute(OTHER_USER_ID, SESSION_ID);

    expect(result.isSuccess()).toBe(true);
    expect(sessions.rows.has(SESSION_ID)).toBe(true);
  });

  describe('audit (logs)', () => {
    it('broken logger after closing the session: the logout still succeeds', async () => {
      logger.breakWith(new Error('broken logger'));

      const result = await useCase.execute(USER_ID, SESSION_ID);

      expect(result.isSuccess()).toBe(true);
      expect(logger.events()).toEqual(['auth.logout.succeeded']);
    });

    it('closing a live session -> info auth.logout.succeeded with sessionClosed = true', async () => {
      await useCase.execute(USER_ID, SESSION_ID);

      expect(logger.events()).toEqual(['auth.logout.succeeded']);
      const entry = logger.find('auth.logout.succeeded')!;
      expect(entry.level).toBe('info');
      expect(entry.data).toEqual({ sessionClosed: true });
    });

    it('session already closed -> sessionClosed = false', async () => {
      sessions.rows.delete(SESSION_ID);

      await useCase.execute(USER_ID, SESSION_ID);

      expect(logger.find('auth.logout.succeeded')!.data).toEqual({
        sessionClosed: false,
      });
    });

    it('repository failure -> 503 error without auth.logout.succeeded', async () => {
      sessions.close = async () =>
        Result.fail(RepositoryError.unavailable('database down'));

      const result = await useCase.execute(USER_ID, SESSION_ID);

      expect(result.isFailure()).toBe(true);
      expect(result.getError().kind).toBe('INFRASTRUCTURE');
      expect(logger.entries).toEqual([]);
    });
  });
});
