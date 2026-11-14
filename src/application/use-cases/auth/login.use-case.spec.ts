import { createHash } from 'node:crypto';
import { AuthErrorCode } from 'src/application/errors/error-codes';
import { PasswordHasher } from 'src/domain/services/password-hasher.service';
import { LoginUseCase } from './login.use-case';
import { RefreshTokenUseCase } from './refresh-token.use-case';
import {
  FakeTokenService,
  InMemoryUserRepository,
  makeRow,
} from './testing/auth-fakes-spec';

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

  beforeEach(() => {
    tokens = new FakeTokenService();
    hasher = new FakePasswordHasher();
    repo = new InMemoryUserRepository(makeRow({ tokenVersion: 5 }));
    useCase = new LoginUseCase(repo, hasher, tokens);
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
    const refresh = new RefreshTokenUseCase(repo, tokens);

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
      const refresh = new RefreshTokenUseCase(repo, tokens);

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
      const refresh = new RefreshTokenUseCase(repo, tokens);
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
});
