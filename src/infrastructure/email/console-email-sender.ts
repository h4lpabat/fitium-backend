import { OnModuleInit } from '@nestjs/common';
import { EmailSender, OutgoingEmail } from 'src/application/ports/email-sender';
import { AppLogger } from 'src/application/shared/app-logger';

/**
 * Development fallback when SMTP is not configured: prints the message so the
 * reset link can be copied. Uses console.warn on purpose, because AppLogger
 * forbids tokens. Never wired in production.
 */
export class ConsoleEmailSender extends EmailSender implements OnModuleInit {
  constructor(private readonly _logger: AppLogger) {
    super();
  }

  onModuleInit(): void {
    this._logger.warn('email.console_sender_active', {
      message:
        'Password reset links will be printed to the console. Do not use this in production.',
    });
  }

  async send(email: OutgoingEmail): Promise<void> {
    console.warn(
      `[email not sent: SMTP is not configured]\nTo: ${email.to}\nSubject: ${email.subject}\n\n${email.text}`,
    );
  }
}
