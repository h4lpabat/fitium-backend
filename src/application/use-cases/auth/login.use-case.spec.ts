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
  let repo: InMemoryUserRepository;
  let hasher: FakePasswordHasher;
  let useCase: LoginUseCase;
  let logger: FakeAppLogger;

  beforeEach(() => {
    tokens = new FakeTokenService();
    hasher = new FakePasswordHasher();
    repo = new InMemoryUserRepository(makeRow({ tokenVersion: 5 }));
    logger = new FakeAppLogger();
    useCase = new LoginUseCase(repo, hasher, tokens, logger, FINGERPRINT_KEY);
  });

  it('guarda el sha256 del refresh (no bcrypt) y su expiración', async () => {
    const result = await useCase.execute({
      email: 'ana@example.com',
      password: 'Secreta123!',
    });

    expect(result.isSuccess()).toBe(true);
    const { refreshToken } = result.getValue();

    expect(repo.row!.hashedRefreshToken).toBe(sha256(refreshToken));
    expect(repo.row!.hashedRefreshToken).toMatch(/^[0-9a-f]{64}$/);
    expect(hasher.hashedInputs).not.toContain(refreshToken);
    expect(repo.row!.refreshTokenExpiresAt!.getTime()).toBe(
      tokens.decode(refreshToken)!.exp! * 1000,
    );
    // Escritura parcial atómica: no reescribe el usuario completo. Abrir sesión
    // incrementa tokenVersion (una sola sesión activa) y los tokens llevan la
    // versión nueva.
    expect(repo.fullUpdateCalls).toBe(0);
    expect(repo.row!.tokenVersion).toBe(6);
    expect(tokens.decode(refreshToken)!.tokenVersion).toBe(6);
    expect(tokens.decode(result.getValue().accessToken)!.tokenVersion).toBe(6);
  });

  it('el refresh emitido en el login sirve para una rotación', async () => {
    const login = await useCase.execute({
      email: 'ana@example.com',
      password: 'Secreta123!',
    });
    const refresh = new RefreshTokenUseCase(repo, tokens, new FakeAppLogger());

    const result = await refresh.execute({
      refreshToken: login.getValue().refreshToken,
    });

    expect(result.isSuccess()).toBe(true);
  });

  it('si tokenVersion cambió durante el login (revocación concurrente) no inicia sesión', async () => {
    const original = repo.startSession.bind(repo);
    repo.startSession = async (id, version, hash, expiresAt) => {
      await repo.revokeAllSessions(id); // revocación que llega en medio
      return original(id, version, hash, expiresAt);
    };

    const result = await useCase.execute({
      email: 'ana@example.com',
      password: 'Secreta123!',
    });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().code).toBe(AuthErrorCode.SESSION_REVOKED);
    expect(repo.row!.tokenVersion).toBe(6);
    expect(repo.row!.hashedRefreshToken).toBeNull();
  });

  describe('una sola sesión activa por usuario', () => {
    const credentials = { email: 'ana@example.com', password: 'Secreta123!' };

    it('un segundo login cierra la sesión anterior: su refresh da SESSION_REVOKED sin tocar la nueva', async () => {
      const refresh = new RefreshTokenUseCase(repo, tokens, new FakeAppLogger());

      const deviceA = await useCase.execute(credentials);
      expect(deviceA.isSuccess()).toBe(true);
      expect(repo.row!.tokenVersion).toBe(6);

      const deviceB = await useCase.execute(credentials);
      expect(deviceB.isSuccess()).toBe(true);
      expect(repo.row!.tokenVersion).toBe(7);
      const sessionB = { ...repo.row! };
      expect(sessionB.hashedRefreshToken).toBe(
        sha256(deviceB.getValue().refreshToken),
      );

      // El access token del dispositivo A lleva una versión que ya no es la
      // del usuario: el guard lo rechaza (ver jwt-auth.guard.spec.ts).
      expect(
        tokens.decode(deviceA.getValue().accessToken)!.tokenVersion,
      ).not.toBe(repo.row!.tokenVersion);

      // El refresh de A no es "reutilización": no revoca la sesión de B.
      const refreshA = await refresh.execute({
        refreshToken: deviceA.getValue().refreshToken,
      });
      expect(refreshA.isFailure()).toBe(true);
      expect(refreshA.getError().kind).toBe('UNAUTHORIZED');
      expect(refreshA.getError().code).toBe(AuthErrorCode.SESSION_REVOKED);
      expect(repo.row).toEqual(sessionB);

      // B sigue renovando con normalidad.
      const refreshB = await refresh.execute({
        refreshToken: deviceB.getValue().refreshToken,
      });
      expect(refreshB.isSuccess()).toBe(true);
      expect(repo.row!.tokenVersion).toBe(7);
      expect(repo.row!.hashedRefreshToken).toBe(
        sha256(refreshB.getValue().refreshToken),
      );
    });

    it('dos logins concurrentes: solo uno gana el CAS; el otro no emite tokens', async () => {
      const [a, b] = await Promise.all([
        useCase.execute(credentials),
        useCase.execute(credentials),
      ]);

      const successes = [a, b].filter((r) => r.isSuccess());
      const failures = [a, b].filter((r) => r.isFailure());
      expect(successes).toHaveLength(1);
      expect(failures).toHaveLength(1);
      expect(failures[0].getError().kind).toBe('UNAUTHORIZED');
      expect(failures[0].getError().code).toBe(AuthErrorCode.SESSION_REVOKED);
      // Un solo incremento y el hash guardado es el del ganador.
      expect(repo.row!.tokenVersion).toBe(6);
      expect(repo.row!.hashedRefreshToken).toBe(
        sha256(successes[0].getValue().refreshToken),
      );
    });

    it('reutilización real (misma tokenVersion, hash ya rotado) sigue revocando todo', async () => {
      const refresh = new RefreshTokenUseCase(repo, tokens, new FakeAppLogger());
      const login = await useCase.execute(credentials);
      const original = login.getValue().refreshToken;

      const rotated = await refresh.execute({ refreshToken: original });
      expect(rotated.isSuccess()).toBe(true);

      const replay = await refresh.execute({ refreshToken: original });
      expect(replay.isFailure()).toBe(true);
      expect(replay.getError().code).toBe(AuthErrorCode.REFRESH_TOKEN_REUSED);
      expect(repo.row!.tokenVersion).toBe(7);
      expect(repo.row!.hashedRefreshToken).toBeNull();
    });

    it('tokenVersion en el tope del INT: no abre sesión ni emite tokens', async () => {
      repo.row!.tokenVersion = 2_147_483_647;

      const result = await useCase.execute(credentials);

      expect(result.isFailure()).toBe(true);
      expect(result.getError().kind).toBe('CONFLICT');
      expect(repo.row!.tokenVersion).toBe(2_147_483_647);
      expect(repo.row!.hashedRefreshToken).toBeNull();
    });
  });

  it('credenciales inválidas responde 401 sin tocar la sesión', async () => {
    const result = await useCase.execute({
      email: 'ana@example.com',
      password: 'otra',
    });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().code).toBe(AuthErrorCode.INVALID_CREDENTIALS);
    expect(repo.row!.hashedRefreshToken).toBeNull();
  });
  describe('auditoría (logs)', () => {
    const credentials = { email: 'ana@example.com', password: 'Secreta123!' };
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
        () => new LoginUseCase(repo, hasher, tokens, logger, ''),
      ).toThrow();
    });

    it('logger roto tras confirmar la sesión: el login igual responde éxito', async () => {
      logger.breakWith(new Error('logger roto'));

      const result = await useCase.execute(credentials);

      expect(result.isSuccess()).toBe(true);
      expect(logger.events()).toEqual(['auth.login.succeeded']);
    });

    it('login correcto → info auth.login.succeeded con userId y si reemplazó una sesión activa', async () => {
      const result = await useCase.execute(credentials);

      expect(result.isSuccess()).toBe(true);
      expect(logger.events()).toEqual(['auth.login.succeeded']);
      const entry = logger.find('auth.login.succeeded')!;
      expect(entry.level).toBe('info');
      expect(entry.data).toEqual({
        userId: USER_ID,
        replacedActiveSession: false,
      });
      expectNoPersonalData();
      // Ni los tokens emitidos.
      const serialized = JSON.stringify(logger.entries);
      expect(serialized).not.toContain(result.getValue().accessToken);
      expect(serialized).not.toContain(result.getValue().refreshToken);
    });

    it('un segundo login registra replacedActiveSession = true (cerró la sesión del otro dispositivo)', async () => {
      await useCase.execute(credentials);
      logger.clear();

      await useCase.execute(credentials);

      expect(logger.find('auth.login.succeeded')!.data).toEqual({
        userId: USER_ID,
        replacedActiveSession: true,
      });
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
        loginFingerprint: loginFingerprint('nadie@example.com', FINGERPRINT_KEY),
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
      repo.row!.isActive = false;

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
      repo.beforeStartSession = async () => {
        await repo.revokeAllSessions(USER_ID);
      };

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

      repo.findByEmail = async () =>
        Result.fail(RepositoryError.unavailable('BD caída'));
      const dbFailure = await useCase.execute(credentials);
      expect(dbFailure.isFailure()).toBe(true);

      expect(logger.entries).toEqual([]);
    });
  });
});
