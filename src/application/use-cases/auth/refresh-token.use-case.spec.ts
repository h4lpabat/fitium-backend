import { createHash } from 'node:crypto';
import { AuthErrorCode } from 'src/application/errors/error-codes';
import { FakeAppLogger } from 'src/application/shared/testing/fake-app-logger';
import { RepositoryError } from 'src/domain/errors/repository.error';
import { TokenSubject } from 'src/domain/services/token.service';
import { Result } from 'src/shared/result';
import { RefreshTokenUseCase } from './refresh-token.use-case';
import {
  FakeTokenService,
  InMemoryUserRepository,
  InMemoryUserSessionRepository,
  OTHER_SESSION_ID,
  OTHER_USER_ID,
  SESSION_ID,
  USER_ID,
  makeRow,
  makeSession,
} from './testing/auth-fakes-spec';

const sha256 = (value: string) =>
  createHash('sha256').update(value, 'utf8').digest('hex');

const DAY_MS = 24 * 3600 * 1000;

describe('RefreshTokenUseCase', () => {
  let tokens: FakeTokenService;
  let users: InMemoryUserRepository;
  let sessions: InMemoryUserSessionRepository;
  let useCase: RefreshTokenUseCase;
  let currentRefresh: string;
  let logger: FakeAppLogger;

  const issueRefresh = (overrides: Partial<TokenSubject> = {}) =>
    tokens.issueRefresh({
      sub: USER_ID,
      name: 'Ana Pérez',
      tokenVersion: 3,
      sessionId: SESSION_ID,
      ...overrides,
    });

  beforeEach(() => {
    tokens = new FakeTokenService();
    currentRefresh = issueRefresh();
    users = new InMemoryUserRepository(makeRow({ tokenVersion: 3 }));
    sessions = new InMemoryUserSessionRepository(users);
    sessions.seed(
      // About to expire: the refresh must extend it.
      makeSession({
        tokenVersion: 3,
        refreshTokenHash: sha256(currentRefresh),
        expiresAt: new Date(Date.now() + 60_000),
      }),
      // Another device of the same user.
      makeSession({ id: OTHER_SESSION_ID, tokenVersion: 3 }),
    );
    logger = new FakeAppLogger();
    useCase = new RefreshTokenUseCase(users, sessions, tokens, logger);
  });

  it('rotates: returns new tokens of the same session, stores the sha256 of the new refresh, extends the expiration and marks the session as used', async () => {
    const before = sessions.rows.get(SESSION_ID)!;

    const result = await useCase.execute({ refreshToken: currentRefresh });

    expect(result.isSuccess()).toBe(true);
    const output = result.getValue();
    expect(output.refreshToken).not.toBe(currentRefresh);
    expect(output.user.id).toBe(USER_ID);
    expect(tokens.decode(output.refreshToken)!.sessionId).toBe(SESSION_ID);
    expect(tokens.decode(output.accessToken)!.sessionId).toBe(SESSION_ID);

    const stored = sessions.rows.get(SESSION_ID)!;
    expect(stored.refreshTokenHash).toBe(sha256(output.refreshToken));
    // Sliding session: new expiration = exp of the new refresh (~7 days).
    expect(stored.expiresAt.getTime()).toBe(
      tokens.decode(output.refreshToken)!.exp! * 1000,
    );
    expect(stored.expiresAt.getTime()).toBeGreaterThan(Date.now() + 6 * DAY_MS);
    expect(stored.lastUsedAt.getTime()).toBeGreaterThan(
      before.lastUsedAt.getTime(),
    );
    expect(users.row!.tokenVersion).toBe(3);
    expect(users.fullUpdateCalls).toBe(0);
  });

  it('reusing a rotated refresh answers 401 and closes ONLY that session', async () => {
    const otherDevice = sessions.rows.get(OTHER_SESSION_ID);
    const first = await useCase.execute({ refreshToken: currentRefresh });
    const rotatedRefresh = first.getValue().refreshToken;

    const replay = await useCase.execute({ refreshToken: currentRefresh });

    expect(replay.isFailure()).toBe(true);
    expect(replay.getError().kind).toBe('UNAUTHORIZED');
    expect(replay.getError().code).toBe(AuthErrorCode.REFRESH_TOKEN_REUSED);
    expect(sessions.rows.has(SESSION_ID)).toBe(false);
    expect(sessions.rows.get(OTHER_SESSION_ID)).toBe(otherDevice);
    expect(users.row!.tokenVersion).toBe(3);

    // The newest token of the closed session is useless too.
    const afterRevoke = await useCase.execute({ refreshToken: rotatedRefresh });
    expect(afterRevoke.getError().code).toBe(AuthErrorCode.SESSION_REVOKED);
  });

  it('a stolen refresh is useless after the victim logs out, and leaves the other session alone', async () => {
    await sessions.close(SESSION_ID, USER_ID);

    const result = await useCase.execute({ refreshToken: currentRefresh });

    expect(result.getError().kind).toBe('UNAUTHORIZED');
    expect(result.getError().code).toBe(AuthErrorCode.SESSION_REVOKED);
    expect([...sessions.rows.keys()]).toEqual([OTHER_SESSION_ID]);
  });

  it("a token version other than the user's answers 401 without closing anything", async () => {
    const result = await useCase.execute({
      refreshToken: issueRefresh({ tokenVersion: 2 }),
    });

    expect(result.getError().kind).toBe('UNAUTHORIZED');
    expect(result.getError().code).toBe(AuthErrorCode.SESSION_REVOKED);
    expect(sessions.rows.size).toBe(2);
  });

  it('a stored session of an older version is revoked even if the token carries the current one', async () => {
    sessions.seed(
      makeSession({
        tokenVersion: 2,
        refreshTokenHash: sha256(currentRefresh),
      }),
    );

    const result = await useCase.execute({ refreshToken: currentRefresh });

    expect(result.getError().code).toBe(AuthErrorCode.SESSION_REVOKED);
  });

  it('a session id that belongs to another user is rejected and stays open', async () => {
    const foreign = makeSession({
      userId: OTHER_USER_ID,
      tokenVersion: 3,
      refreshTokenHash: sha256(currentRefresh),
    });
    sessions.seed(foreign);

    const result = await useCase.execute({ refreshToken: currentRefresh });

    expect(result.getError().code).toBe(AuthErrorCode.SESSION_REVOKED);
    expect(sessions.rows.get(SESSION_ID)).toBe(foreign);
  });

  it('losing the compare-and-swap answers 401 and does not close the session', async () => {
    sessions.forceCasLoss = true;
    const before = sessions.rows.get(SESSION_ID);

    const result = await useCase.execute({ refreshToken: currentRefresh });

    expect(result.getError().kind).toBe('UNAUTHORIZED');
    expect(result.getError().code).toBe(AuthErrorCode.REFRESH_TOKEN_REUSED);
    expect(sessions.rows.get(SESSION_ID)).toBe(before);
  });

  it('a password change between the read and the rotation issues no tokens', async () => {
    const findSession = sessions.findByIdAndUserId.bind(sessions);
    sessions.findByIdAndUserId = async (sessionId, userId) => {
      const found = await findSession(sessionId, userId);
      users.raiseTokenVersion();
      return found;
    };

    const result = await useCase.execute({ refreshToken: currentRefresh });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().kind).toBe('UNAUTHORIZED');
    expect(sessions.rows.get(SESSION_ID)!.refreshTokenHash).toBe(
      sha256(currentRefresh),
    );
  });

  it('two concurrent refreshes with the same token: only one gets tokens', async () => {
    const results = await Promise.all([
      useCase.execute({ refreshToken: currentRefresh }),
      useCase.execute({ refreshToken: currentRefresh }),
    ]);

    const successes = results.filter((r) => r.isSuccess());
    const failures = results.filter((r) => r.isFailure());
    expect(successes).toHaveLength(1);
    expect(failures).toHaveLength(1);
    expect(failures[0].getError().kind).toBe('UNAUTHORIZED');
    expect(sessions.rows.get(SESSION_ID)!.refreshTokenHash).toBe(
      sha256(successes[0].getValue().refreshToken),
    );
  });

  it('a session expired in the database answers 401 SESSION_EXPIRED', async () => {
    sessions.seed(
      makeSession({
        tokenVersion: 3,
        refreshTokenHash: sha256(currentRefresh),
        expiresAt: new Date(Date.now() - 1000),
      }),
    );

    const result = await useCase.execute({ refreshToken: currentRefresh });

    expect(result.getError().code).toBe(AuthErrorCode.SESSION_EXPIRED);
  });

  it('ignores the legacy hash and expiration of the user row', async () => {
    users.row!.hashedRefreshToken = 'c'.repeat(64);
    users.row!.refreshTokenExpiresAt = new Date(Date.now() - 1000);

    const result = await useCase.execute({ refreshToken: currentRefresh });

    expect(result.isSuccess()).toBe(true);
    expect(users.row!.hashedRefreshToken).toBe('c'.repeat(64));
  });

  it('a token that does not verify answers 401', async () => {
    const result = await useCase.execute({ refreshToken: 'not-a-jwt' });

    expect(result.getError().kind).toBe('UNAUTHORIZED');
    expect(result.getError().code).toBe(AuthErrorCode.INVALID_REFRESH_TOKEN);
  });

  it('an inactive user answers 403', async () => {
    users.row!.isActive = false;

    const result = await useCase.execute({ refreshToken: currentRefresh });

    expect(result.getError().kind).toBe('FORBIDDEN');
  });

  it.each([
    ['reading the session', 'findByIdAndUserId'],
    ['rotating the session', 'rotate'],
  ] as const)(
    'repository failure while %s -> 503 without tokens nor events',
    async (_label, method) => {
      sessions[method] = async () =>
        Result.fail(RepositoryError.unavailable('database down'));

      const result = await useCase.execute({ refreshToken: currentRefresh });

      expect(result.isFailure()).toBe(true);
      expect(result.getError().kind).toBe('INFRASTRUCTURE');
      expect(logger.entries).toEqual([]);
    },
  );

  describe('audit (logs)', () => {
    /** No token nor hash may appear in the entries. */
    function expectNoSecrets(...secrets: string[]): void {
      const serialized = JSON.stringify(logger.entries);
      for (const secret of [
        currentRefresh,
        sha256(currentRefresh),
        ...secrets,
      ]) {
        expect(serialized).not.toContain(secret);
      }
    }

    it('broken logger after rotating: the refresh still succeeds', async () => {
      logger.breakWith(new Error('broken logger'));

      const result = await useCase.execute({ refreshToken: currentRefresh });

      expect(result.isSuccess()).toBe(true);
      expect(logger.events()).toEqual(['auth.refresh.succeeded']);
    });

    it('successful refresh -> debug auth.refresh.succeeded with userId (and nothing else)', async () => {
      const result = await useCase.execute({ refreshToken: currentRefresh });

      expect(logger.events()).toEqual(['auth.refresh.succeeded']);
      const entry = logger.find('auth.refresh.succeeded')!;
      expect(entry.level).toBe('debug');
      expect(entry.data).toEqual({ userId: USER_ID });
      expectNoSecrets(
        result.getValue().refreshToken,
        result.getValue().accessToken,
      );
    });

    it('invalid or expired JWT -> no events (noise: the 401 is already in the access log)', async () => {
      await useCase.execute({ refreshToken: 'not-a-jwt' });

      expect(logger.entries).toEqual([]);
    });

    it('signed refresh of a missing user -> warn auth.refresh.rejected user_not_found', async () => {
      const orphan = issueRefresh({ sub: OTHER_USER_ID });

      await useCase.execute({ refreshToken: orphan });

      expect(logger.events()).toEqual(['auth.refresh.rejected']);
      const entry = logger.find('auth.refresh.rejected')!;
      expect(entry.level).toBe('warn');
      expect(entry.data).toEqual({
        userId: OTHER_USER_ID,
        reason: 'user_not_found',
      });
      expectNoSecrets(orphan);
    });

    it('deactivated user -> warn auth.refresh.rejected inactive_user', async () => {
      users.row!.isActive = false;

      await useCase.execute({ refreshToken: currentRefresh });

      expect(logger.events()).toEqual(['auth.refresh.rejected']);
      const entry = logger.find('auth.refresh.rejected')!;
      expect(entry.level).toBe('warn');
      expect(entry.data).toEqual({ userId: USER_ID, reason: 'inactive_user' });
    });

    it.each([
      ['an outdated token version', () => users.raiseTokenVersion()],
      ['a closed session', () => sessions.rows.delete(SESSION_ID)],
    ])(
      '%s (normal flow) -> info auth.refresh.rejected session_revoked',
      async (_label, arrange) => {
        arrange();

        await useCase.execute({ refreshToken: currentRefresh });

        expect(logger.events()).toEqual(['auth.refresh.rejected']);
        const entry = logger.find('auth.refresh.rejected')!;
        expect(entry.level).toBe('info');
        expect(entry.data).toEqual({
          userId: USER_ID,
          reason: 'session_revoked',
        });
        expectNoSecrets();
      },
    );

    it('session expired in the database -> warn auth.refresh.rejected session_expired', async () => {
      sessions.seed(
        makeSession({
          tokenVersion: 3,
          expiresAt: new Date(Date.now() - 1000),
        }),
      );

      await useCase.execute({ refreshToken: currentRefresh });

      expect(logger.events()).toEqual(['auth.refresh.rejected']);
      const entry = logger.find('auth.refresh.rejected')!;
      expect(entry.level).toBe('warn');
      expect(entry.data).toEqual({
        userId: USER_ID,
        reason: 'session_expired',
      });
    });

    it('lost rotation -> warn auth.refresh.rejected concurrent_rotation, without succeeded', async () => {
      sessions.forceCasLoss = true;

      await useCase.execute({ refreshToken: currentRefresh });

      expect(logger.events()).toEqual(['auth.refresh.rejected']);
      expect(logger.find('auth.refresh.rejected')!.data).toEqual({
        userId: USER_ID,
        reason: 'concurrent_rotation',
      });
    });

    it('reuse of a rotated refresh -> warn auth.refresh.reuse_detected with the closed session', async () => {
      const first = await useCase.execute({ refreshToken: currentRefresh });
      logger.clear();

      await useCase.execute({ refreshToken: currentRefresh });

      expect(logger.events()).toEqual(['auth.refresh.reuse_detected']);
      const entry = logger.find('auth.refresh.reuse_detected')!;
      expect(entry.level).toBe('warn');
      expect(entry.data).toEqual({
        userId: USER_ID,
        sessionId: SESSION_ID,
        sessionRevoked: true,
      });
      expect(entry.error).toBeUndefined();
      expectNoSecrets(first.getValue().refreshToken);
    });

    it('reuse of a session closed meanwhile -> sessionRevoked = false', async () => {
      await useCase.execute({ refreshToken: currentRefresh });
      logger.clear();
      sessions.close = async () => Result.ok(false);

      const replay = await useCase.execute({ refreshToken: currentRefresh });

      expect(replay.getError().code).toBe(AuthErrorCode.REFRESH_TOKEN_REUSED);
      expect(logger.find('auth.refresh.reuse_detected')!.data).toEqual({
        userId: USER_ID,
        sessionId: SESSION_ID,
        sessionRevoked: false,
      });
    });

    it('reuse with a database failure while closing -> reuse_detected with the error attached', async () => {
      await useCase.execute({ refreshToken: currentRefresh });
      logger.clear();
      const failure = RepositoryError.unavailable('database down');
      sessions.close = async () => Result.fail(failure);

      const replay = await useCase.execute({ refreshToken: currentRefresh });

      expect(replay.getError().kind).toBe('INFRASTRUCTURE');
      expect(logger.events()).toEqual(['auth.refresh.reuse_detected']);
      const entry = logger.find('auth.refresh.reuse_detected')!;
      expect(entry.level).toBe('warn');
      expect(entry.data).toEqual({
        userId: USER_ID,
        sessionId: SESSION_ID,
        sessionRevoked: false,
      });
      expect(entry.error).toBe(failure);
    });

    it('reuse with the token version at the INT limit: closing one session does not need to raise it', async () => {
      const maxVersion = 2_147_483_647;
      users.row!.tokenVersion = maxVersion;
      sessions.seed(makeSession({ tokenVersion: maxVersion }));

      const replay = await useCase.execute({
        refreshToken: issueRefresh({ tokenVersion: maxVersion }),
      });

      expect(replay.getError().code).toBe(AuthErrorCode.REFRESH_TOKEN_REUSED);
      expect(sessions.rows.has(SESSION_ID)).toBe(false);
      expect(users.row!.tokenVersion).toBe(maxVersion);
    });

    it('database failure while reading the user -> no auth.refresh.* events (the filter logs the 5xx)', async () => {
      users.findById = async () =>
        Result.fail(RepositoryError.unavailable('database down'));

      const result = await useCase.execute({ refreshToken: currentRefresh });

      expect(result.isFailure()).toBe(true);
      expect(logger.entries).toEqual([]);
    });
  });
});
