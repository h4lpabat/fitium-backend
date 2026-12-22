import { EmailSender, OutgoingEmail } from 'src/application/ports/email-sender';

/**
 * Development fallback when SMTP is not configured: prints the message so the
 * reset link can be copied. Uses console.warn on purpose, because AppLogger
 * forbids tokens. Never wired in production.
 */
export class ConsoleEmailSender extends EmailSender {
  async send(email: OutgoingEmail): Promise<void> {
    console.warn(
      `[email not sent: SMTP is not configured]\nTo: ${email.to}\nSubject: ${email.subject}\n\n${email.text}`,
    );
  }
}
