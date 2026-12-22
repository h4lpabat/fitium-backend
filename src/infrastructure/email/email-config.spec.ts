import { resolveEmailConfig } from './email-config';

const completeEnv = {
  SMTP_HOST: 'smtp-relay.brevo.com',
  SMTP_PORT: '587',
  SMTP_USER: 'mail-login',
  SMTP_PASSWORD: 'z'.repeat(16),
  MAIL_FROM: 'Fitium <sender@example.com>',
  APP_PUBLIC_URL: 'https://app.example.com',
};

const requiredNames = Object.keys(completeEnv);
const smtpNames = requiredNames.filter((name) => name !== 'APP_PUBLIC_URL');

const captureErrorMessage = (env: Record<string, string>): string => {
  try {
    resolveEmailConfig(env);
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error('Expected resolveEmailConfig to throw');
};

describe('resolveEmailConfig', () => {
  it('returns an smtp config with a numeric port when every variable is set', () => {
    expect(resolveEmailConfig(completeEnv)).toEqual({
      kind: 'smtp',
      smtp: {
        host: 'smtp-relay.brevo.com',
        port: 587,
        user: 'mail-login',
        password: 'z'.repeat(16),
        from: 'Fitium <sender@example.com>',
      },
      appPublicUrl: 'https://app.example.com',
    });
  });

  it.each(requiredNames)(
    'throws in production naming %s when it is missing, without leaking values',
    (name) => {
      const message = captureErrorMessage({
        ...completeEnv,
        NODE_ENV: 'production',
        [name]: undefined,
      });

      expect(message).toContain(name);
      for (const value of Object.values(completeEnv)) {
        if (value !== '587') expect(message).not.toContain(value);
      }
    },
  );

  it('treats a blank variable as missing in production', () => {
    const message = captureErrorMessage({
      ...completeEnv,
      NODE_ENV: 'production',
      SMTP_PASSWORD: '   ',
    });

    expect(message).toContain('SMTP_PASSWORD');
  });

  it('falls back to the console with the default public URL outside production', () => {
    expect(resolveEmailConfig({})).toEqual({
      kind: 'console',
      appPublicUrl: 'http://localhost:5173',
    });
  });

  it.each(smtpNames)(
    'throws outside production naming %s when the SMTP setup is partial',
    (name) => {
      const message = captureErrorMessage({
        ...completeEnv,
        [name]: undefined,
      });

      expect(message).toContain(name);
      for (const otherName of smtpNames.filter((other) => other !== name)) {
        expect(message).not.toContain(otherName);
      }
      for (const value of Object.values(completeEnv)) {
        if (value !== '587') expect(message).not.toContain(value);
      }
    },
  );

  it('names every missing variable when only one SMTP variable is set', () => {
    const message = captureErrorMessage({ SMTP_PASSWORD: 'z'.repeat(16) });

    for (const name of ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'MAIL_FROM']) {
      expect(message).toContain(name);
    }
    expect(message).not.toContain('z'.repeat(16));
  });

  it('treats empty SMTP variables as not set', () => {
    const emptySmtp = Object.fromEntries(smtpNames.map((name) => [name, '']));

    expect(resolveEmailConfig(emptySmtp)).toEqual({
      kind: 'console',
      appPublicUrl: 'http://localhost:5173',
    });
  });

  it.each(['abc', '587abc', '5.5', '0', '70000'])(
    'throws naming SMTP_PORT for the invalid port "%s"',
    (port) => {
      const message = captureErrorMessage({ ...completeEnv, SMTP_PORT: port });

      expect(message).toContain('SMTP_PORT');
      expect(message).not.toContain(port === '0' ? '"0"' : port);
    },
  );

  it.each([
    'app.example.com',
    'localhost:5173',
    '/reset',
    'ftp://app.example.com',
    'http:app.example.com',
    'https://',
  ])('throws naming APP_PUBLIC_URL for "%s" in any environment', (url) => {
    for (const nodeEnv of ['production', 'development']) {
      const message = captureErrorMessage({
        ...completeEnv,
        NODE_ENV: nodeEnv,
        APP_PUBLIC_URL: url,
      });

      expect(message).toContain('APP_PUBLIC_URL');
      expect(message).not.toContain(url === 'https://' ? '"https://"' : url);
    }
  });

  it.each([
    'https://gym.example.com/#/login',
    'https://gym.example.com/#',
    'https://gym.example.com?ref=mail',
    'https://gym.example.com/?',
  ])('rejects "%s" because of its hash or query', (url) => {
    const message = captureErrorMessage({
      ...completeEnv,
      APP_PUBLIC_URL: url,
    });

    expect(message).toContain('APP_PUBLIC_URL');
    expect(message).not.toContain('gym.example.com');
  });

  it('validates APP_PUBLIC_URL even without SMTP settings', () => {
    expect(captureErrorMessage({ APP_PUBLIC_URL: 'not-a-url' })).toContain(
      'APP_PUBLIC_URL',
    );
  });
});
