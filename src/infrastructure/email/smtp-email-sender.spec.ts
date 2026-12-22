import { EmailSender } from 'src/application/ports/email-sender';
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
  const transportFactory = jest.fn().mockReturnValue({ sendMail });
  return { sendMail, transportFactory };
};

describe('SmtpEmailSender', () => {
  it('implements the email sender port', () => {
    const { transportFactory } = buildTransport();

    expect(new SmtpEmailSender(config, transportFactory)).toBeInstanceOf(
      EmailSender,
    );
  });

  it.each([587, 2525, 25])(
    'requires STARTTLS on port %i so credentials never travel in clear',
    (port) => {
      const { transportFactory } = buildTransport();

      new SmtpEmailSender({ ...config, port }, transportFactory);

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

    new SmtpEmailSender({ ...config, port: 465 }, transportFactory);

    expect(transportFactory).toHaveBeenCalledWith({
      host: 'smtp-relay.brevo.com',
      port: 465,
      secure: true,
      auth: { user: 'mail-login', pass: 'z'.repeat(16) },
    });
  });

  it('sends the email from the configured sender', async () => {
    const { sendMail, transportFactory } = buildTransport();

    await new SmtpEmailSender(config, transportFactory).send(email);

    expect(sendMail).toHaveBeenCalledWith({
      from: 'Fitium <sender@example.com>',
      ...email,
    });
  });

  it('rejects when the transport fails to send', async () => {
    const { sendMail, transportFactory } = buildTransport();
    sendMail.mockRejectedValue(new Error('Invalid login'));

    await expect(
      new SmtpEmailSender(config, transportFactory).send(email),
    ).rejects.toThrow('Invalid login');
  });
});
