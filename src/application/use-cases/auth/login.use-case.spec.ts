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
    // Escritura parcial: no reescribe el usuario completo (ni tokenVersion).
    expect(repo.fullUpdateCalls).toBe(0);
    expect(repo.row!.tokenVersion).toBe(5);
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
    const original = repo.storeRefreshToken.bind(repo);
    repo.storeRefreshToken = async (id, version, hash, expiresAt) => {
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
