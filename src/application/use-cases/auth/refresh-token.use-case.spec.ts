import { createHash } from 'node:crypto';
import { AuthErrorCode } from 'src/application/errors/error-codes';
import { RefreshTokenUseCase } from './refresh-token.use-case';
import {
  FakeTokenService,
  InMemoryUserRepository,
  USER_ID,
  makeRow,
} from './testing/auth-fakes-spec';

const sha256 = (value: string) =>
  createHash('sha256').update(value, 'utf8').digest('hex');

const DAY_MS = 24 * 3600 * 1000;

describe('RefreshTokenUseCase', () => {
  let tokens: FakeTokenService;
  let repo: InMemoryUserRepository;
  let useCase: RefreshTokenUseCase;
  let currentRefresh: string;

  beforeEach(() => {
    tokens = new FakeTokenService();
    currentRefresh = tokens.issueRefresh({
      sub: USER_ID,
      name: 'Ana Pérez',
      tokenVersion: 3,
    });
    repo = new InMemoryUserRepository(
      makeRow({
        tokenVersion: 3,
        hashedRefreshToken: sha256(currentRefresh),
        // Sesión a punto de caducar: el refresh debe extenderla.
        refreshTokenExpiresAt: new Date(Date.now() + 60_000),
      }),
    );
    useCase = new RefreshTokenUseCase(repo, tokens);
  });

  it('rota: devuelve tokens nuevos, guarda el sha256 del nuevo refresh y extiende la expiración', async () => {
    const result = await useCase.execute({ refreshToken: currentRefresh });

    expect(result.isSuccess()).toBe(true);
    const output = result.getValue();
    expect(output.refreshToken).not.toBe(currentRefresh);
    expect(output.user.id).toBe(USER_ID);

    expect(repo.row!.hashedRefreshToken).toBe(sha256(output.refreshToken));
    expect(repo.row!.hashedRefreshToken).toMatch(/^[0-9a-f]{64}$/);
    // Sesión deslizante: nueva expiración = exp del nuevo refresh (~7 días).
    const newExp = tokens.decode(output.refreshToken)!.exp! * 1000;
    expect(repo.row!.refreshTokenExpiresAt!.getTime()).toBe(newExp);
    expect(repo.row!.refreshTokenExpiresAt!.getTime()).toBeGreaterThan(
      Date.now() + 6 * DAY_MS,
    );
    expect(repo.row!.tokenVersion).toBe(3);
    // Nunca reescribe el usuario completo.
    expect(repo.fullUpdateCalls).toBe(0);
  });

  it('reutilizar un refresh ya rotado responde 401 y revoca todas las sesiones', async () => {
    const first = await useCase.execute({ refreshToken: currentRefresh });
    expect(first.isSuccess()).toBe(true);
    const rotatedRefresh = first.getValue().refreshToken;

    const replay = await useCase.execute({ refreshToken: currentRefresh });

    expect(replay.isFailure()).toBe(true);
    expect(replay.getError().kind).toBe('UNAUTHORIZED');
    expect(replay.getError().code).toBe(AuthErrorCode.REFRESH_TOKEN_REUSED);
    expect(repo.row!.tokenVersion).toBe(4);
    expect(repo.row!.hashedRefreshToken).toBeNull();
    expect(repo.row!.refreshTokenExpiresAt).toBeNull();

    // El token legítimo más reciente también queda invalidado.
    const afterRevoke = await useCase.execute({ refreshToken: rotatedRefresh });
    expect(afterRevoke.isFailure()).toBe(true);
    expect(afterRevoke.getError().kind).toBe('UNAUTHORIZED');
  });

  it('un refresh robado no sirve tras logout + nuevo login de la víctima', async () => {
    const stolen = currentRefresh;
    // logout: revocación atómica.
    await repo.revokeAllSessions(USER_ID);
    // nuevo login: misma forma que LoginUseCase (lee versión 4, abre sesión
    // con versión 5 y hash nuevo).
    const fresh = tokens.issueRefresh({
      sub: USER_ID,
      name: 'Ana Pérez',
      tokenVersion: 5,
    });
    await repo.startSession(
      USER_ID,
      4,
      sha256(fresh),
      new Date(Date.now() + 7 * DAY_MS),
    );

    const result = await useCase.execute({ refreshToken: stolen });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().kind).toBe('UNAUTHORIZED');
    expect(result.getError().code).toBe(AuthErrorCode.SESSION_REVOKED);
    // La sesión nueva de la víctima no se toca.
    expect(repo.row!.hashedRefreshToken).toBe(sha256(fresh));
    expect(repo.row!.tokenVersion).toBe(5);
  });

  it('reutilización leída antes de un login concurrente: no cierra la sesión nueva', async () => {
    const first = await useCase.execute({ refreshToken: currentRefresh });
    expect(first.isSuccess()).toBe(true);

    // Un login abre sesión (v3 -> v4) justo después de que el refresh
    // reutilizado leyera el usuario con v3 y antes de que revoque.
    const fresh = tokens.issueRefresh({
      sub: USER_ID,
      name: 'Ana Pérez',
      tokenVersion: 4,
    });
    const originalFindById = repo.findById.bind(repo);
    repo.findById = async (id) => {
      const read = await originalFindById(id);
      await repo.startSession(
        USER_ID,
        3,
        sha256(fresh),
        new Date(Date.now() + 7 * DAY_MS),
      );
      return read;
    };

    const replay = await useCase.execute({ refreshToken: currentRefresh });

    expect(replay.isFailure()).toBe(true);
    expect(replay.getError().code).toBe(AuthErrorCode.REFRESH_TOKEN_REUSED);
    // La revocación estaba condicionada a v3: la sesión v4 sigue viva.
    expect(repo.row!.tokenVersion).toBe(4);
    expect(repo.row!.hashedRefreshToken).toBe(sha256(fresh));
  });

  it('tokenVersion distinta a la del usuario responde 401 sin emitir tokens', async () => {
    const oldVersion = tokens.issueRefresh({
      sub: USER_ID,
      name: 'Ana Pérez',
      tokenVersion: 2,
    });
    const before = { ...repo.row! };

    const result = await useCase.execute({ refreshToken: oldVersion });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().kind).toBe('UNAUTHORIZED');
    expect(result.getError().code).toBe(AuthErrorCode.SESSION_REVOKED);
    expect(repo.row).toEqual(before);
  });

  it('si el compare-and-swap no actualiza ninguna fila responde 401', async () => {
    repo.forceCasLoss = true;
    const before = { ...repo.row! };

    const result = await useCase.execute({ refreshToken: currentRefresh });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().kind).toBe('UNAUTHORIZED');
    expect(result.getError().code).toBe(AuthErrorCode.REFRESH_TOKEN_REUSED);
    expect(repo.row).toEqual(before);
  });

  it('dos refresh concurrentes con el mismo token: solo uno obtiene tokens', async () => {
    const [a, b] = await Promise.all([
      useCase.execute({ refreshToken: currentRefresh }),
      useCase.execute({ refreshToken: currentRefresh }),
    ]);

    const successes = [a, b].filter((r) => r.isSuccess());
    const failures = [a, b].filter((r) => r.isFailure());
    expect(successes).toHaveLength(1);
    expect(failures).toHaveLength(1);
    expect(failures[0].getError().kind).toBe('UNAUTHORIZED');
    expect(repo.row!.hashedRefreshToken).toBe(
      sha256(successes[0].getValue().refreshToken),
    );
  });

  it('sesión expirada en BD responde 401', async () => {
    repo.row!.refreshTokenExpiresAt = new Date(Date.now() - 1000);

    const result = await useCase.execute({ refreshToken: currentRefresh });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().code).toBe(AuthErrorCode.SESSION_EXPIRED);
  });

  it('hash heredado de bcrypt no coincide: 401 y revocación (re-login obligatorio)', async () => {
    repo.row!.hashedRefreshToken =
      '$2b$10$abcdefghijklmnopqrstuvabcdefghijklmnopqrstuvwxyz0123';

    const result = await useCase.execute({ refreshToken: currentRefresh });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().kind).toBe('UNAUTHORIZED');
    expect(repo.row!.hashedRefreshToken).toBeNull();
  });

  it('token con firma inválida responde 401', async () => {
    const result = await useCase.execute({ refreshToken: 'no-es-un-jwt' });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().code).toBe(AuthErrorCode.INVALID_REFRESH_TOKEN);
  });

  it('usuario inactivo responde 403', async () => {
    repo.row!.isActive = false;

    const result = await useCase.execute({ refreshToken: currentRefresh });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().kind).toBe('FORBIDDEN');
  });
});
