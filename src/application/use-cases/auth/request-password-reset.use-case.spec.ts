import { FakeAppLogger } from 'src/application/shared/testing/fake-app-logger';
import { RepositoryError } from 'src/domain/errors/repository.error';
import { Result } from 'src/shared/result';
import { hashPasswordResetToken } from './password-reset-token';
import {
  PASSWORD_RESET_COOLDOWN_SECONDS,
  PASSWORD_RESET_NEUTRAL_MESSAGE,
  RequestPasswordResetUseCase,
} from './request-password-reset.use-case';
import {
  InMemoryUserRepository,
  USER_ID,
  UserRow,
  makeRow,
} from './testing/auth-fakes-spec';
import {
  FakeEmailSender,
  InMemoryPasswordResetTokenRepository,
} from './testing/password-reset-fakes-spec';

const APP_URL = 'https://gym.fitium.co/';
const START = new Date('2026-12-21T10:00:00.000Z');
const flushPromises = () => new Promise((resolve) => setImmediate(resolve));

describe('RequestPasswordResetUseCase', () => {
  let users: InMemoryUserRepository;
  let tokens: InMemoryPasswordResetTokenRepository;
  let emailSender: FakeEmailSender;
  let logger: FakeAppLogger;
  let now: Date;

  const buildUseCase = (overrides: Partial<UserRow> = {}) => {
    users = new InMemoryUserRepository(makeRow(overrides));
    return new RequestPasswordResetUseCase(
      users,
      tokens,
      emailSender,
      logger,
      APP_URL,
      () => now,
    );
  };

  const advanceSeconds = (seconds: number) => {
    now = new Date(now.getTime() + seconds * 1000);
  };

  const expectNeutralSuccess = (
    result: Awaited<ReturnType<RequestPasswordResetUseCase['execute']>>,
  ) => {
    expect(result.isSuccess()).toBe(true);
    expect(result.getValue()).toEqual({
      message: PASSWORD_RESET_NEUTRAL_MESSAGE,
    });
  };

  beforeEach(() => {
    tokens = new InMemoryPasswordResetTokenRepository();
    emailSender = new FakeEmailSender();
    logger = new FakeAppLogger();
    now = START;
  });

  it('exposes the neutral message and a 60 second cooldown', () => {
    expect(PASSWORD_RESET_NEUTRAL_MESSAGE).toBe(
      'Si el correo está registrado, te enviamos un enlace para restablecer la contraseña.',
    );
    expect(PASSWORD_RESET_COOLDOWN_SECONDS).toBe(60);
  });

  it('returns the neutral message and sends no email when the email is not registered', async () => {
    const result = await buildUseCase().execute({ email: 'who@example.com' });
    await flushPromises();

    expectNeutralSuccess(result);
    expect(tokens.tokens).toHaveLength(0);
    expect(emailSender.sent).toHaveLength(0);
  });

  it('returns the neutral message and sends no email when the user is inactive', async () => {
    const useCase = buildUseCase({ isActive: false });

    const result = await useCase.execute({ email: 'ana@example.com' });
    await flushPromises();

    expectNeutralSuccess(result);
    expect(tokens.tokens).toHaveLength(0);
    expect(emailSender.sent).toHaveLength(0);
  });

  it('issues a token expiring in 30 minutes and emails a link whose token hashes to the stored hash', async () => {
    const useCase = buildUseCase();

    const result = await useCase.execute({ email: '  Ana@Example.COM ' });
    await flushPromises();

    expectNeutralSuccess(result);
    expect(tokens.tokens).toHaveLength(1);
    expect(tokens.tokens[0].userId).toBe(USER_ID);
    expect(tokens.tokens[0].expiresAt).toEqual(
      new Date('2026-12-21T10:30:00.000Z'),
    );
    expect(emailSender.sent).toHaveLength(1);
    expect(emailSender.sent[0].to).toBe('ana@example.com');
    const linkMatch = emailSender.sent[0].text.match(
      /https:\/\/gym\.fitium\.co\/#\/restablecer-contrasena\?token=([A-Za-z0-9_-]{43})/,
    );
    expect(linkMatch).not.toBeNull();
    expect(tokens.tokens[0].tokenHash).toBe(
      hashPasswordResetToken(linkMatch![1]),
    );
    expect(logger.find('auth.password_reset.requested')?.data).toEqual({
      userId: USER_ID,
    });
  });

  it.each([0, 59])(
    'skips issuing and emailing when the last token is %i seconds old',
    async (ageSeconds) => {
      const useCase = buildUseCase();
      await useCase.execute({ email: 'ana@example.com' });
      advanceSeconds(ageSeconds);

      const result = await useCase.execute({ email: 'ana@example.com' });
      await flushPromises();

      expectNeutralSuccess(result);
      expect(tokens.tokens).toHaveLength(1);
      expect(emailSender.sent).toHaveLength(1);
    },
  );

  it.each([60, 61])(
    'issues again when the last token is %i seconds old',
    async (ageSeconds) => {
      const useCase = buildUseCase();
      await useCase.execute({ email: 'ana@example.com' });
      advanceSeconds(ageSeconds);

      await useCase.execute({ email: 'ana@example.com' });
      await flushPromises();

      expect(tokens.tokens).toHaveLength(2);
      expect(emailSender.sent).toHaveLength(2);
    },
  );

  it('sends a single email when the same user is requested concurrently', async () => {
    const useCase = buildUseCase();

    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        useCase.execute({ email: 'ana@example.com' }),
      ),
    );
    await flushPromises();

    results.forEach(expectNeutralSuccess);
    expect(tokens.tokens).toHaveLength(1);
    expect(emailSender.sent).toHaveLength(1);
  });

  it('does not wait for the email to be sent before answering', async () => {
    emailSender.hangs = true;

    const result = await buildUseCase().execute({ email: 'ana@example.com' });

    expectNeutralSuccess(result);
  });

  it('still returns the neutral message when the email sender throws, and logs auth.password_reset.email_failed with userId only', async () => {
    emailSender.failure = new Error('550 ana@example.com rejected');

    const result = await buildUseCase().execute({ email: 'ana@example.com' });
    await flushPromises();

    expectNeutralSuccess(result);
    const entry = logger.find('auth.password_reset.email_failed');
    expect(entry?.level).toBe('error');
    expect(entry?.data).toEqual({ userId: USER_ID });
    expect(entry?.error).toBeUndefined();
  });

  it.each(['user lookup', 'token repository'])(
    'fails with an infrastructure error when the %s fails',
    async (failingDependency) => {
      const useCase = buildUseCase();
      const failure = RepositoryError.unavailable();
      if (failingDependency === 'user lookup') {
        jest
          .spyOn(users, 'findByEmail')
          .mockResolvedValue(Result.fail(failure));
      } else {
        tokens.failure = failure;
      }

      const result = await useCase.execute({ email: 'ana@example.com' });

      expect(result.isFailure()).toBe(true);
      expect(result.getError().kind).toBe('INFRASTRUCTURE');
      expect(emailSender.sent).toHaveLength(0);
    },
  );

  it('fails without emailing when the token cannot be stored, and allows a retry', async () => {
    const useCase = buildUseCase();
    jest
      .spyOn(tokens, 'issue')
      .mockResolvedValueOnce(Result.fail(RepositoryError.timeout()));

    const failed = await useCase.execute({ email: 'ana@example.com' });
    await flushPromises();

    expect(failed.isFailure()).toBe(true);
    expect(failed.getError().kind).toBe('INFRASTRUCTURE');
    expect(emailSender.sent).toHaveLength(0);

    await useCase.execute({ email: 'ana@example.com' });
    await flushPromises();

    expect(emailSender.sent).toHaveLength(1);
  });
});
