import { AuthErrorCode } from 'src/application/errors/error-codes';
import { FakeAppLogger } from 'src/application/shared/testing/fake-app-logger';
import { RepositoryError } from 'src/domain/errors/repository.error';
import { PasswordHasher } from 'src/domain/services/password-hasher.service';
import { hashPasswordResetToken } from './password-reset-token';
import { ResetPasswordUseCase } from './reset-password.use-case';
import { InMemoryPasswordResetTokenRepository } from './testing/password-reset-fakes-spec';

const TOKEN = 'A'.repeat(43);
const NEW_PASSWORD = 'Nueva456!';
const NEW_HASH = `$2b$10$fakehash:${NEW_PASSWORD}`;
const USER_ID = 'user-1';
const NOW = new Date('2026-12-21T10:00:00.000Z');
const INVALID_LINK_MESSAGE =
  'El enlace no es válido o ya venció. Pide uno nuevo.';

class FakePasswordHasher implements PasswordHasher {
  readonly hashed: string[] = [];
  /** When set, `hash` rejects with this error. */
  failure: Error | null = null;

  async hash(password: string): Promise<string> {
    if (this.failure) throw this.failure;
    this.hashed.push(password);
    return `$2b$10$fakehash:${password}`;
  }

  async compare(password: string, hash: string): Promise<boolean> {
    return hash === `$2b$10$fakehash:${password}`;
  }
}

describe('ResetPasswordUseCase', () => {
  let tokens: InMemoryPasswordResetTokenRepository;
  let hasher: FakePasswordHasher;
  let logger: FakeAppLogger;
  let useCase: ResetPasswordUseCase;

  const execute = (token = TOKEN, newPassword = NEW_PASSWORD) =>
    useCase.execute({ token, newPassword });

  const issueToken = (expiresAt = new Date(NOW.getTime() + 60_000)) =>
    tokens.issue(USER_ID, hashPasswordResetToken(TOKEN), expiresAt, NOW);

  const expectNoSecretsLogged = () => {
    const serialized = JSON.stringify(logger.entries);
    for (const secret of [
      TOKEN,
      hashPasswordResetToken(TOKEN),
      NEW_PASSWORD,
      'fakehash',
    ]) {
      expect(serialized).not.toContain(secret);
    }
  };

  beforeEach(() => {
    tokens = new InMemoryPasswordResetTokenRepository();
    hasher = new FakePasswordHasher();
    logger = new FakeAppLogger();
    useCase = new ResetPasswordUseCase(tokens, hasher, logger, () => NOW);
  });

  it.each(['', 'short', `${TOKEN} `, 'A'.repeat(44), `${'A'.repeat(42)}=`])(
    'rejects a malformed token with AUTH_PASSWORD_RESET_TOKEN_INVALID without touching the repository (%j)',
    async (token) => {
      const consume = jest.spyOn(tokens, 'consumeAndSetPassword');

      const result = await execute(token);

      expect(result.isFailure()).toBe(true);
      expect(result.getError().code).toBe(
        AuthErrorCode.PASSWORD_RESET_TOKEN_INVALID,
      );
      expect(result.getError().kind).toBe('VALIDATION');
      expect(result.getError().message).toBe(INVALID_LINK_MESSAGE);
      expect(consume).not.toHaveBeenCalled();
      expect(hasher.hashed).toEqual([]);
    },
  );

  it('rejects a weak password with the Password value-object message before hashing', async () => {
    const consume = jest.spyOn(tokens, 'consumeAndSetPassword');

    const result = await execute(TOKEN, 'corta');

    expect(result.isFailure()).toBe(true);
    expect(result.getError().kind).toBe('VALIDATION');
    expect(result.getError().message).toBe(
      'La contraseña debe tener al menos 8 caracteres.',
    );
    expect(hasher.hashed).toEqual([]);
    expect(consume).not.toHaveBeenCalled();
  });

  it('hashes the new password and consumes the token by its sha256 hash', async () => {
    await issueToken();
    const consume = jest.spyOn(tokens, 'consumeAndSetPassword');

    const result = await execute();

    expect(result.isSuccess()).toBe(true);
    expect(hasher.hashed).toEqual([NEW_PASSWORD]);
    expect(consume).toHaveBeenCalledWith(
      hashPasswordResetToken(TOKEN),
      NEW_HASH,
      NOW,
    );
    expect(tokens.passwordHashes.get(USER_ID)).toBe(NEW_HASH);
  });

  it('changes the password only once when the same link is submitted twice at the same time', async () => {
    await issueToken();

    const results = await Promise.all([
      execute(TOKEN, NEW_PASSWORD),
      execute(TOKEN, 'Otra789!x'),
    ]);

    expect(results.filter((result) => result.isSuccess())).toHaveLength(1);
    const rejected = results.find((result) => result.isFailure())!;
    expect(rejected.getError().code).toBe(
      AuthErrorCode.PASSWORD_RESET_TOKEN_INVALID,
    );
  });

  it.each([
    ['unknown', async () => undefined],
    ['expired', async () => void (await issueToken(NOW))],
  ])(
    'fails with AUTH_PASSWORD_RESET_TOKEN_INVALID when the repository returns INVALID (%s token)',
    async (_label, arrange) => {
      await arrange();

      const result = await execute();

      expect(result.isFailure()).toBe(true);
      expect(result.getError().code).toBe(
        AuthErrorCode.PASSWORD_RESET_TOKEN_INVALID,
      );
      expect(result.getError().kind).toBe('VALIDATION');
      expect(result.getError().message).toBe(INVALID_LINK_MESSAGE);
    },
  );

  it('rejects the link of a user deactivated after it was issued', async () => {
    await issueToken();
    tokens.inactiveUserIds.add(USER_ID);

    const result = await execute();

    expect(result.isFailure()).toBe(true);
    expect(result.getError().code).toBe(
      AuthErrorCode.PASSWORD_RESET_TOKEN_INVALID,
    );
    expect(tokens.passwordHashes.has(USER_ID)).toBe(false);
    // Rolled back like the real transaction: the token stays unused.
    expect(tokens.tokens[0].usedAt).toBeNull();
  });

  it('maps a hasher failure to AUTH_PASSWORD_HASH_FAILED', async () => {
    hasher.failure = new Error('bcrypt down');
    const consume = jest.spyOn(tokens, 'consumeAndSetPassword');

    const result = await execute();

    expect(result.isFailure()).toBe(true);
    expect(result.getError().code).toBe(AuthErrorCode.PASSWORD_HASH_FAILED);
    expect(result.getError().kind).toBe('INFRASTRUCTURE');
    expect(consume).not.toHaveBeenCalled();
  });

  it('propagates a repository failure without logging an outcome', async () => {
    tokens.failure = RepositoryError.unavailable('database down');

    const result = await execute();

    expect(result.isFailure()).toBe(true);
    expect(result.getError().kind).toBe('INFRASTRUCTURE');
    expect(logger.entries).toEqual([]);
  });

  it('logs auth.password_reset.completed with userId-free data', async () => {
    await issueToken();

    await execute();

    expect(logger.events()).toEqual(['auth.password_reset.completed']);
    const entry = logger.find('auth.password_reset.completed')!;
    expect(entry.level).toBe('info');
    expect(entry.data).toBeUndefined();
    expectNoSecretsLogged();
  });

  it('logs auth.password_reset.rejected with reason invalid_token and no secrets', async () => {
    await execute();

    expect(logger.events()).toEqual(['auth.password_reset.rejected']);
    const entry = logger.find('auth.password_reset.rejected')!;
    expect(entry.level).toBe('warn');
    expect(entry.data).toEqual({ reason: 'invalid_token' });
    expectNoSecretsLogged();
  });

  it('still succeeds when the logger throws after the password was changed', async () => {
    await issueToken();
    logger.breakWith(new Error('broken logger'));

    const result = await execute();

    expect(result.isSuccess()).toBe(true);
  });
});
