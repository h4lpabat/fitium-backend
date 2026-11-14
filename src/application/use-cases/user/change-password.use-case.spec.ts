import { createHash } from 'node:crypto';
import { AuthErrorCode } from 'src/application/errors/error-codes';
import { PasswordHasher } from 'src/domain/services/password-hasher.service';
import {
  InMemoryUserRepository,
  USER_ID,
  makeRow,
} from '../auth/testing/auth-fakes-spec';
import { ChangePasswordUseCase } from './change-password.use-case';

const sha256 = (value: string) =>
  createHash('sha256').update(value, 'utf8').digest('hex');

const DAY_MS = 24 * 3600 * 1000;
const CURRENT = 'Actual123!';
const NEW = 'Nueva456!';

class FakePasswordHasher implements PasswordHasher {
  /** Se ejecuta durante hash(): simula peticiones que llegan "en medio". */
  public duringHash?: () => Promise<void>;

  async hash(password: string): Promise<string> {
    await this.duringHash?.();
    return `$2b$10$fakehash:${password}`;
  }

  async compare(password: string, hash: string): Promise<boolean> {
    return hash === `$2b$10$fakehash:${password}`;
  }
}

describe('ChangePasswordUseCase', () => {
  let repo: InMemoryUserRepository;
  let hasher: FakePasswordHasher;
  let useCase: ChangePasswordUseCase;
  const originalRefreshHash = sha256('refresh-original');

  beforeEach(() => {
    hasher = new FakePasswordHasher();
    repo = new InMemoryUserRepository(
      makeRow({
        passwordHash: `$2b$10$fakehash:${CURRENT}`,
        tokenVersion: 3,
        hashedRefreshToken: originalRefreshHash,
        refreshTokenExpiresAt: new Date(Date.now() + 7 * DAY_MS),
      }),
    );
    useCase = new ChangePasswordUseCase(repo, hasher);
  });

  it('guarda la nueva contraseña y revoca todas las sesiones en una sola operación', async () => {
    const spy = jest.spyOn(repo, 'changePasswordAndRevokeSessions');

    const result = await useCase.execute(USER_ID, {
      currentPassword: CURRENT,
      newPassword: NEW,
    });

    expect(result.isSuccess()).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith(
      USER_ID,
      `$2b$10$fakehash:${CURRENT}`,
      `$2b$10$fakehash:${NEW}`,
    );
    expect(repo.fullUpdateCalls).toBe(0);
    expect(repo.row!.passwordHash).toBe(`$2b$10$fakehash:${NEW}`);
    expect(repo.row!.tokenVersion).toBe(4);
    expect(repo.row!.hashedRefreshToken).toBeNull();
    expect(repo.row!.refreshTokenExpiresAt).toBeNull();
  });

  it('una rotación concurrente del refresh no se resucita ni se conserva', async () => {
    const rotatedHash = sha256('refresh-rotado');
    hasher.duringHash = async () => {
      // Rotación que llega mientras bcrypt calcula el nuevo hash.
      await repo.rotateRefreshToken(
        USER_ID,
        3,
        originalRefreshHash,
        rotatedHash,
        new Date(Date.now() + 7 * DAY_MS),
      );
    };

    const result = await useCase.execute(USER_ID, {
      currentPassword: CURRENT,
      newPassword: NEW,
    });

    expect(result.isSuccess()).toBe(true);
    expect(repo.row!.hashedRefreshToken).toBeNull();
    expect(repo.row!.hashedRefreshToken).not.toBe(originalRefreshHash);
    expect(repo.row!.refreshTokenExpiresAt).toBeNull();
    expect(repo.row!.tokenVersion).toBe(4);
  });

  it('una revocación concurrente no se deshace: tokenVersion se incrementa sobre el valor actual', async () => {
    hasher.duringHash = async () => {
      await repo.revokeAllSessions(USER_ID); // 3 -> 4 (p. ej. logout)
    };

    const result = await useCase.execute(USER_ID, {
      currentPassword: CURRENT,
      newPassword: NEW,
    });

    expect(result.isSuccess()).toBe(true);
    // Con el `update` completo anterior quedaría en 3 (valor leído).
    expect(repo.row!.tokenVersion).toBe(5);
    expect(repo.row!.hashedRefreshToken).toBeNull();
  });

  it('si otro cambio de contraseña ganó la carrera responde 409 sin modificar nada', async () => {
    hasher.duringHash = async () => {
      await repo.changePasswordAndRevokeSessions(
        USER_ID,
        `$2b$10$fakehash:${CURRENT}`,
        '$2b$10$fakehash:OtraClave789!',
      );
    };

    const result = await useCase.execute(USER_ID, {
      currentPassword: CURRENT,
      newPassword: NEW,
    });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().kind).toBe('CONFLICT');
    expect(result.getError().code).toBe(AuthErrorCode.PASSWORD_CHANGE_CONFLICT);
    expect(repo.row!.passwordHash).toBe('$2b$10$fakehash:OtraClave789!');
    expect(repo.row!.tokenVersion).toBe(4);
  });

  it('contraseña actual incorrecta: 401 y no escribe', async () => {
    const before = { ...repo.row! };

    const result = await useCase.execute(USER_ID, {
      currentPassword: 'Incorrecta1!',
      newPassword: NEW,
    });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().code).toBe(AuthErrorCode.INVALID_CURRENT_PASSWORD);
    expect(repo.row).toEqual(before);
  });

  it('nueva contraseña igual a la actual: PASSWORD_REUSED y no escribe', async () => {
    const before = { ...repo.row! };

    const result = await useCase.execute(USER_ID, {
      currentPassword: CURRENT,
      newPassword: CURRENT,
    });

    expect(result.isFailure()).toBe(true);
    expect(result.getError().code).toBe(AuthErrorCode.PASSWORD_REUSED);
    expect(repo.row).toEqual(before);
  });
});
