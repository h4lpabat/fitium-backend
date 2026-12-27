import { createHash } from 'node:crypto';
import { AuthErrorCode } from 'src/application/errors/error-codes';
import { FakeAppLogger } from 'src/application/shared/testing/fake-app-logger';
import { RepositoryError } from 'src/domain/errors/repository.error';
import { PasswordHasher } from 'src/domain/services/password-hasher.service';
import { Result } from 'src/shared/result';
import {
  InMemoryUserRepository,
  InMemoryUserSessionRepository,
  USER_ID,
  makeRow,
  makeSession,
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
  let logger: FakeAppLogger;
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
    logger = new FakeAppLogger();
    useCase = new ChangePasswordUseCase(repo, hasher, logger);
  });

  describe('auditoría (logs)', () => {
    /** Ni contraseñas ni hashes en ninguna entrada. */
    function expectNoSecrets(): void {
      const serialized = JSON.stringify(logger.entries);
      for (const secret of [CURRENT, NEW, 'fakehash', '$2b$']) {
        expect(serialized).not.toContain(secret);
      }
    }

    it('logger roto tras guardar la contraseña: el cambio igual responde éxito', async () => {
      logger.breakWith(new Error('logger roto'));

      const result = await useCase.execute(USER_ID, {
        currentPassword: CURRENT,
        newPassword: NEW,
      });

      expect(result.isSuccess()).toBe(true);
      expect(logger.events()).toEqual(['user.password.changed']);
    });

    it('cambio correcto → info user.password.changed con targetUserId y changedBy = self', async () => {
      const result = await useCase.execute(USER_ID, {
        currentPassword: CURRENT,
        newPassword: NEW,
      });

      expect(result.isSuccess()).toBe(true);
      expect(logger.events()).toEqual(['user.password.changed']);
      const entry = logger.find('user.password.changed')!;
      expect(entry.level).toBe('info');
      expect(entry.data).toEqual({ targetUserId: USER_ID, changedBy: 'self' });
      expectNoSecrets();
    });

    it('contraseña actual incorrecta → warn user.password.change_rejected bad_current_password', async () => {
      const result = await useCase.execute(USER_ID, {
        currentPassword: 'Incorrecta1!',
        newPassword: NEW,
      });

      expect(result.isFailure()).toBe(true);
      expect(logger.events()).toEqual(['user.password.change_rejected']);
      const entry = logger.find('user.password.change_rejected')!;
      expect(entry.level).toBe('warn');
      expect(entry.data).toEqual({
        targetUserId: USER_ID,
        reason: 'bad_current_password',
      });
      expectNoSecrets();
      expect(JSON.stringify(logger.entries)).not.toContain('Incorrecta1!');
    });

    it('otro cambio ganó la carrera → warn user.password.change_rejected concurrent_change y sin changed', async () => {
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
      expect(logger.events()).toEqual(['user.password.change_rejected']);
      expect(logger.find('user.password.change_rejected')!.data).toEqual({
        targetUserId: USER_ID,
        reason: 'concurrent_change',
      });
    });

    it.each([
      [
        'nueva igual a la actual (validación)',
        () => ({ currentPassword: CURRENT, newPassword: CURRENT }),
        () => undefined,
      ],
      [
        'nueva contraseña débil (validación)',
        () => ({ currentPassword: CURRENT, newPassword: 'corta' }),
        () => undefined,
      ],
      [
        'fallo de BD al guardar',
        () => ({ currentPassword: CURRENT, newPassword: NEW }),
        () => {
          repo.changePasswordAndRevokeSessions = async () =>
            Result.fail(RepositoryError.unavailable('BD caída'));
        },
      ],
      [
        'fallo de bcrypt',
        () => ({ currentPassword: CURRENT, newPassword: NEW }),
        () => {
          hasher.compare = async () => {
            throw new Error('bcrypt caído');
          };
        },
      ],
    ])('%s → sin eventos', async (_label, input, arrange) => {
      arrange();

      const result = await useCase.execute(USER_ID, input());

      expect(result.isFailure()).toBe(true);
      expect(logger.entries).toEqual([]);
    });

    it('usuario inexistente → sin eventos', async () => {
      const result = await new ChangePasswordUseCase(
        new InMemoryUserRepository(null),
        hasher,
        logger,
      ).execute(USER_ID, { currentPassword: CURRENT, newPassword: NEW });

      expect(result.isFailure()).toBe(true);
      expect(logger.entries).toEqual([]);
    });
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

  it('a session rotated while the password is being changed does not survive the change', async () => {
    const sessions = new InMemoryUserSessionRepository(repo);
    const session = makeSession({ tokenVersion: 3 });
    sessions.seed(session);
    const rotatedHash = sha256('refresh-rotado');
    const extended = new Date(Date.now() + 7 * DAY_MS);
    hasher.duringHash = async () => {
      // Rotation that arrives while bcrypt computes the new hash.
      const rotated = await sessions.rotate(
        session.renew(rotatedHash, extended).getValue(),
        session.refreshTokenHash,
      );
      expect(rotated.getValue()).toBe(true);
    };

    const result = await useCase.execute(USER_ID, {
      currentPassword: CURRENT,
      newPassword: NEW,
    });

    expect(result.isSuccess()).toBe(true);
    expect(repo.row!.tokenVersion).toBe(4);
    const stored = sessions.rows.get(session.id)!;
    expect(stored.tokenVersion).not.toBe(repo.row!.tokenVersion);
    const lateRotation = await sessions.rotate(
      stored.renew(sha256('refresh-tardio'), extended).getValue(),
      rotatedHash,
    );
    expect(lateRotation.getValue()).toBe(false);
  });

  it('una revocación concurrente no se deshace: tokenVersion se incrementa sobre el valor actual', async () => {
    hasher.duringHash = async () => {
      repo.raiseTokenVersion(); // 3 -> 4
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
