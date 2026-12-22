import { EmailSender } from 'src/application/ports/email-sender';
import { ConsoleEmailSender } from './console-email-sender';

describe('ConsoleEmailSender', () => {
  afterEach(() => jest.restoreAllMocks());

  it('implements the email sender port', () => {
    expect(new ConsoleEmailSender()).toBeInstanceOf(EmailSender);
  });

  it('prints the recipient and the text body with console.warn', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

    await new ConsoleEmailSender().send({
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
