import { createHash } from 'node:crypto';
import { AuthErrorCode } from 'src/application/errors/error-codes';
import { FakeAppLogger } from 'src/application/shared/testing/fake-app-logger';
import { PasswordHasher } from 'src/domain/services/password-hasher.service';
import { Result } from 'src/shared/result';
import { RepositoryError } from 'src/domain/errors/repository.error';
import { loginFingerprint } from './login-fingerprint';
import { LoginUseCase } from './login.use-case';
import { RefreshTokenUseCase } from './refresh-token.use-case';
import {
  FakeTokenService,
  InMemoryUserRepository,
  InMemoryUserSessionRepository,
  USER_ID,
  makeRow,
} from './testing/auth-fakes-spec';

const FINGERPRINT_KEY = 'clave-huella-login-spec';

const sha256 = (value: string) =>
  createHash('sha256').update(value, 'utf8').digest('hex');

class FakePasswordHasher implements PasswordHasher {
  public hashedInputs: string[] = [];

  async hash(password: string): Promise<string> {
    this.hashedInputs.push(password);
    return `$2b$10$fakehashfakehashfakehash${password.length}`;
  }

  async compare(password: string, hash: string): Promise<boolean> {
    return password === 'Secreta123!' && hash.startsWith('$2b$');
  }
}

describe('LoginUseCase', () => {
  let tokens: FakeTokenService;
  let users: InMemoryUserRepository;
  let sessions: InMemoryUserSessionRepository;
  let hasher: FakePasswordHasher;
  let useCase: LoginUseCase;
  let logger: FakeAppLogger;
  let refresh: RefreshTokenUseCase;
  const credentials = { email: 'ana@example.com', password: 'Secreta123!' };

  beforeEach(() => {
    tokens = new FakeTokenService();
    hasher = new FakePasswordHasher();
    users = new InMemoryUserRepository(makeRow({ tokenVersion: 5 }));
    sessions = new InMemoryUserSessionRepository(users);
    logger = new FakeAppLogger();
    useCase = new LoginUseCase(
      users,
      sessions,
      hasher,
      tokens,
      logger,
      FINGERPRINT_KEY,
    );
    refresh = new RefreshTokenUseCase(
      users,
      sessions,
      tokens,
      new FakeAppLogger(),
    );
  });

  it('opens a session with the sha256 of the refresh (not bcrypt) and its expiration', async () => {
    const result = await useCase.execute(credentials);

    expect(result.isSuccess()).toBe(true);
    const { accessToken, refreshToken } = result.getValue();

    expect(sessions.rows.size).toBe(1);
    const [session] = sessions.rows.values();
    expect(session.userId).toBe(USER_ID);
    expect(session.refreshTokenHash).toBe(sha256(refreshToken));
    expect(hasher.hashedInputs).not.toContain(refreshToken);
    expect(session.expiresAt.getTime()).toBe(
      tokens.decode(refreshToken)!.exp! * 1000,
    );
    // Both tokens belong to that session and carry the current version, which
    // the login does not raise.
    for (const token of [accessToken, refreshToken]) {
      expect(tokens.decode(token)).toMatchObject({
        sub: USER_ID,
        sessionId: session.id,
        tokenVersion: 5,
      });
    }
    expect(session.tokenVersion).toBe(5);
    expect(users.row!.tokenVersion).toBe(5);
    expect(users.fullUpdateCalls).toBe(0);
  });

  it('the refresh issued by the login can be rotated', async () => {
    const login = await useCase.execute(credentials);

    const result = await refresh.execute({
      refreshToken: login.getValue().refreshToken,
    });

    expect(result.isSuccess()).toBe(true);
  });

  it('if the token version changed during the login (concurrent revocation) it does not log in', async () => {
    sessions.beforeOpen = () => users.raiseTokenVersion();

    const result = await useCase.execute(credentials);

    expect(result.isFailure()).toBe(true);
    expect(result.getError().kind).toBe('UNAUTHORIZED');
    expect(result.getError().code).toBe(AuthErrorCode.SESSION_REVOKED);
    expect(sessions.rows.size).toBe(0);
  });

  it('repository failure while opening the session -> 503 without tokens nor success event', async () => {
    sessions.open = async () =>
      Result.fail(RepositoryError.unavailable('database down'));

    const result = await useCase.execute(credentials);

    expect(result.isFailure()).toBe(true);
    expect(result.getError().kind).toBe('INFRASTRUCTURE');
    expect(logger.entries).toEqual([]);
  });

  describe('several devices per user', () => {
    it('a second login keeps the first session: both refreshes work', async () => {
      const deviceA = await useCase.execute(credentials);
      const deviceB = await useCase.execute(credentials);

      expect(sessions.rows.size).toBe(2);
      for (const device of [deviceA, deviceB]) {
        const refreshed = await refresh.execute({
          refreshToken: device.getValue().refreshToken,
        });
        expect(refreshed.isSuccess()).toBe(true);
      }
      expect(users.row!.tokenVersion).toBe(5);
    });

    it('two concurrent logins both succeed, each with its own session', async () => {
      const results = await Promise.all([
        useCase.execute(credentials),
        useCase.execute(credentials),
      ]);

      expect(results.map((r) => r.isSuccess())).toEqual([true, true]);
      expect(
        [...sessions.rows.values()].map((s) => s.refreshTokenHash).sort(),
      ).toEqual(results.map((r) => sha256(r.getValue().refreshToken)).sort());
    });

    it('real reuse (rotated hash) on one device leaves the other session alone', async () => {
      const stolen = (await useCase.execute(credentials)).getValue();
      const other = (await useCase.execute(credentials)).getValue();
      await refresh.execute({ refreshToken: stolen.refreshToken });

      const replay = await refresh.execute({
        refreshToken: stolen.refreshToken,
      });

      expect(replay.getError().code).toBe(AuthErrorCode.REFRESH_TOKEN_REUSED);
      expect([...sessions.rows.keys()]).toEqual([
        tokens.decode(other.refreshToken)!.sessionId,
      ]);
      expect(users.row!.tokenVersion).toBe(5);
    });

    it('token version at the INT limit: the login works because it does not raise it', async () => {
      users.row!.tokenVersion = 2_147_483_647;

      const result = await useCase.execute(credentials);

      expect(result.isSuccess()).toBe(true);
      expect(users.row!.tokenVersion).toBe(2_147_483_647);
    });
  });

  it('credenciales inválidas responde 401 sin tocar la sesión', async () => {
    const result = await useCase.execute({
      email: 'ana@example.com',
      password: 'otra',
    });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().code).toBe(AuthErrorCode.INVALID_CREDENTIALS);
    expect(sessions.rows.size).toBe(0);
  });

  describe('auditoría (logs)', () => {
    const fingerprint = loginFingerprint('ana@example.com', FINGERPRINT_KEY);

    /** Nada del correo ni de la contraseña puede aparecer en ninguna entrada. */
    function expectNoPersonalData(): void {
      const serialized = JSON.stringify(logger.entries);
      expect(serialized).not.toContain('ana@example.com');
      expect(serialized.toLowerCase()).not.toContain('ana@');
      expect(serialized).not.toContain('Secreta123!');
      expect(serialized).not.toContain('otra-clave');
      expect(serialized).not.toContain('Ana Pérez');
    }

    it('rechaza una clave de huella vacía al construirse', () => {
      expect(
        () => new LoginUseCase(users, sessions, hasher, tokens, logger, ''),
      ).toThrow();
    });

    it('logger roto tras confirmar la sesión: el login igual responde éxito', async () => {
      logger.breakWith(new Error('logger roto'));

      const result = await useCase.execute(credentials);

      expect(result.isSuccess()).toBe(true);
      expect(logger.events()).toEqual(['auth.login.succeeded']);
    });

    it('successful login -> info auth.login.succeeded with userId and sessionId', async () => {
      const result = await useCase.execute(credentials);

      expect(result.isSuccess()).toBe(true);
      expect(logger.events()).toEqual(['auth.login.succeeded']);
      const entry = logger.find('auth.login.succeeded')!;
      expect(entry.level).toBe('info');
      expect(entry.data).toEqual({
        userId: USER_ID,
        sessionId: [...sessions.rows.keys()][0],
      });
      expectNoPersonalData();
      // Nor the issued tokens.
      const serialized = JSON.stringify(logger.entries);
      expect(serialized).not.toContain(result.getValue().accessToken);
      expect(serialized).not.toContain(result.getValue().refreshToken);
    });

    it('correo desconocido → warn auth.login.failed unknown_user con huella y SIN userId', async () => {
      const result = await useCase.execute({
        email: '  Nadie@Example.com ',
        password: 'Secreta123!',
      });

      expect(result.isFailure()).toBe(true);
      expect(logger.events()).toEqual(['auth.login.failed']);
      const entry = logger.find('auth.login.failed')!;
      expect(entry.level).toBe('warn');
      expect(entry.data).toEqual({
        reason: 'unknown_user',
        loginFingerprint: loginFingerprint(
          'nadie@example.com',
          FINGERPRINT_KEY,
        ),
      });
      expect(JSON.stringify(logger.entries).toLowerCase()).not.toContain(
        'nadie',
      );
    });

    it('contraseña incorrecta → warn auth.login.failed bad_credentials con huella y userId', async () => {
      const result = await useCase.execute({
        email: 'ana@example.com',
        password: 'otra-clave',
      });

      expect(result.isFailure()).toBe(true);
      expect(logger.events()).toEqual(['auth.login.failed']);
      const entry = logger.find('auth.login.failed')!;
      expect(entry.level).toBe('warn');
      expect(entry.data).toEqual({
        reason: 'bad_credentials',
        loginFingerprint: fingerprint,
        userId: USER_ID,
      });
      expectNoPersonalData();
    });

    it('cuenta desactivada → warn auth.login.failed inactive_user', async () => {
      users.row!.isActive = false;

      const result = await useCase.execute(credentials);

      expect(result.isFailure()).toBe(true);
      expect(logger.events()).toEqual(['auth.login.failed']);
      const entry = logger.find('auth.login.failed')!;
      expect(entry.level).toBe('warn');
      expect(entry.data).toEqual({
        reason: 'inactive_user',
        loginFingerprint: fingerprint,
        userId: USER_ID,
      });
      expectNoPersonalData();
    });

    it('CAS perdido (sesión cambiada durante el login) → warn session_conflict y NO succeeded', async () => {
      sessions.beforeOpen = () => users.raiseTokenVersion();

      const result = await useCase.execute(credentials);

      expect(result.isFailure()).toBe(true);
      expect(logger.events()).toEqual(['auth.login.failed']);
      expect(logger.find('auth.login.failed')!.data).toEqual({
        reason: 'session_conflict',
        loginFingerprint: fingerprint,
        userId: USER_ID,
      });
    });

    it('fallo de infraestructura (bcrypt o BD) → sin eventos auth.login.* (el 5xx lo registra el filtro)', async () => {
      hasher.compare = async () => {
        throw new Error('bcrypt caído');
      };
      const bcryptFailure = await useCase.execute(credentials);
      expect(bcryptFailure.isFailure()).toBe(true);

      users.findByEmail = async () =>
        Result.fail(RepositoryError.unavailable('BD caída'));
      const dbFailure = await useCase.execute(credentials);
      expect(dbFailure.isFailure()).toBe(true);

      expect(logger.entries).toEqual([]);
    });
  });
});
