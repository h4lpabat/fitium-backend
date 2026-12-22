import { EmailSender } from 'src/application/ports/email-sender';
import { FakeAppLogger } from 'src/application/shared/testing/fake-app-logger';
import { SmtpConfig } from './email-config';
import { SmtpEmailSender } from './smtp-email-sender';

const config: SmtpConfig = {
  host: 'smtp-relay.brevo.com',
  port: 587,
  user: 'mail-login',
  password: 'z'.repeat(16),
  from: 'Fitium <sender@example.com>',
};

const email = {
  to: 'member@example.com',
  subject: 'Restablece tu contraseña',
  text: 'Plain body',
  html: '<p>Html body</p>',
};

const buildTransport = () => {
  const sendMail = jest.fn().mockResolvedValue({});
  const verify = jest.fn().mockResolvedValue(true);
  const transportFactory = jest.fn().mockReturnValue({ sendMail, verify });
  return { sendMail, verify, transportFactory };
};

describe('SmtpEmailSender', () => {
  it('implements the email sender port', () => {
    const { transportFactory } = buildTransport();

    expect(
      new SmtpEmailSender(config, new FakeAppLogger(), transportFactory),
    ).toBeInstanceOf(EmailSender);
  });

  it.each([587, 2525, 25])(
    'requires STARTTLS on port %i so credentials never travel in clear',
    (port) => {
      const { transportFactory } = buildTransport();

      new SmtpEmailSender(
        { ...config, port },
        new FakeAppLogger(),
        transportFactory,
      );

      expect(transportFactory).toHaveBeenCalledWith({
        host: 'smtp-relay.brevo.com',
        port,
        secure: false,
        requireTLS: true,
        auth: { user: 'mail-login', pass: 'z'.repeat(16) },
      });
    },
  );

  it('uses implicit TLS on port 465', () => {
    const { transportFactory } = buildTransport();

    new SmtpEmailSender(
      { ...config, port: 465 },
      new FakeAppLogger(),
      transportFactory,
    );

    expect(transportFactory).toHaveBeenCalledWith({
      host: 'smtp-relay.brevo.com',
      port: 465,
      secure: true,
      auth: { user: 'mail-login', pass: 'z'.repeat(16) },
    });
  });

  it('sends the email from the configured sender', async () => {
    const { sendMail, transportFactory } = buildTransport();

    await new SmtpEmailSender(
      config,
      new FakeAppLogger(),
      transportFactory,
    ).send(email);

    expect(sendMail).toHaveBeenCalledWith({
      from: 'Fitium <sender@example.com>',
      ...email,
    });
  });

  it('rejects when the transport fails to send', async () => {
    const { sendMail, transportFactory } = buildTransport();
    sendMail.mockRejectedValue(new Error('Invalid login'));

    await expect(
      new SmtpEmailSender(config, new FakeAppLogger(), transportFactory).send(
        email,
      ),
    ).rejects.toThrow('Invalid login');
  });

  describe('startup verification', () => {
    const flush = () => new Promise((resolve) => setImmediate(resolve));

    const start = (verify: jest.Mock) => {
      const logger = new FakeAppLogger();
      const transportFactory = jest
        .fn()
        .mockReturnValue({ sendMail: jest.fn(), verify });
      const sender = new SmtpEmailSender(config, logger, transportFactory);
      return { logger, result: sender.onModuleInit() };
    };

    it('does not wait for the server, so boot is never blocked', () => {
      const verify = jest.fn().mockReturnValue(new Promise(() => {}));

      const { logger, result } = start(verify);

      expect(result).toBeUndefined();
      expect(verify).toHaveBeenCalledTimes(1);
      expect(logger.entries).toHaveLength(0);
    });

    it('logs that SMTP is ready when the server accepts the settings', async () => {
      const { logger } = start(jest.fn().mockResolvedValue(true));

      await flush();

      expect(logger.entries).toHaveLength(1);
      expect(logger.find('email.smtp_ready')?.level).toBe('info');
    });

    it('logs only the error code and name when verification fails', async () => {
      const failure = Object.assign(
        new Error(`535 rejected mail-login ${'z'.repeat(16)}`),
        { code: 'EAUTH' },
      );
      const { logger } = start(jest.fn().mockRejectedValue(failure));

      await flush();

      expect(logger.entries).toEqual([
        {
          level: 'warn',
          event: 'email.smtp_verify_failed',
          data: { errorCode: 'EAUTH', errorName: 'Error' },
          error: undefined,
        },
      ]);
    });

    it('does not throw when verification throws synchronously', async () => {
      const verify = jest.fn(() => {
        throw new TypeError('broken transport');
      });

      const { logger } = start(verify);
      await flush();

      expect(logger.find('email.smtp_verify_failed')?.data).toEqual({
        errorCode: undefined,
        errorName: 'TypeError',
      });
    });
  });
});
