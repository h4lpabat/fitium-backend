import { EmailSender } from 'src/application/ports/email-sender';
import { FakeAppLogger } from 'src/application/shared/testing/fake-app-logger';
import { ConsoleEmailSender } from './console-email-sender';

describe('ConsoleEmailSender', () => {
  afterEach(() => jest.restoreAllMocks());

  it('implements the email sender port', () => {
    expect(new ConsoleEmailSender(new FakeAppLogger())).toBeInstanceOf(
      EmailSender,
    );
  });

  it('logs one startup warning that links go to the console', () => {
    const logger = new FakeAppLogger();

    new ConsoleEmailSender(logger).onModuleInit();

    expect(logger.entries).toHaveLength(1);
    expect(logger.find('email.console_sender_active')).toMatchObject({
      level: 'warn',
      data: {
        message:
          'Password reset links will be printed to the console. Do not use this in production.',
      },
    });
  });

  it('prints the recipient and the text body with console.warn', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

    await new ConsoleEmailSender(new FakeAppLogger()).send({
      to: 'member@example.com',
      subject: 'Subject',
      text: 'Open http://localhost:5173/#/restablecer-contrasena?token=abc',
      html: '<p>Html body</p>',
    });

    expect(warn).toHaveBeenCalledTimes(1);
    const [printed] = warn.mock.calls[0];
    expect(printed).toContain('member@example.com');
    expect(printed).toContain(
      'Open http://localhost:5173/#/restablecer-contrasena?token=abc',
    );
  });
});
