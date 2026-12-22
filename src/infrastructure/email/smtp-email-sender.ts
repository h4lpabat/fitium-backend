import { OnModuleInit } from '@nestjs/common';
import * as nodemailer from 'nodemailer';
import { EmailSender, OutgoingEmail } from 'src/application/ports/email-sender';
import { AppLogger } from 'src/application/shared/app-logger';
import { SmtpConfig } from './email-config';

interface SmtpTransportOptions {
  host: string;
  port: number;
  secure: boolean;
  requireTLS?: boolean;
  auth: { user: string; pass: string };
}

interface SmtpTransport {
  sendMail(message: OutgoingEmail & { from: string }): Promise<unknown>;
  verify(): Promise<unknown>;
}

type SmtpTransportFactory = (options: SmtpTransportOptions) => SmtpTransport;

/** Port 465 speaks TLS from the start; other ports upgrade with STARTTLS. */
const IMPLICIT_TLS_PORT = 465;

export class SmtpEmailSender extends EmailSender implements OnModuleInit {
  private readonly _transport: SmtpTransport;
  private readonly _from: string;

  constructor(
    config: SmtpConfig,
    private readonly _logger: AppLogger,
    transportFactory: SmtpTransportFactory = nodemailer.createTransport,
  ) {
    super();
    this._from = config.from;
    this._transport = transportFactory({
      host: config.host,
      port: config.port,
      secure: config.port === IMPLICIT_TLS_PORT,
      // Fail instead of sending credentials in clear if STARTTLS is missing.
      ...(config.port !== IMPLICIT_TLS_PORT && { requireTLS: true }),
      auth: { user: config.user, pass: config.password },
    });
  }

  /** Not awaited: an unreachable SMTP server must not delay or stop boot. */
  onModuleInit(): void {
    void this.verifyConnection();
  }

  async send(email: OutgoingEmail): Promise<void> {
    await this._transport.sendMail({
      from: this._from,
      to: email.to,
      subject: email.subject,
      text: email.text,
      html: email.html,
    });
  }

  private async verifyConnection(): Promise<void> {
    try {
      await this._transport.verify();
      this._logger.info('email.smtp_ready');
    } catch (error) {
      // Only code and name: SMTP error messages can echo the login or address.
      const { code, name } = (error ?? {}) as { code?: string; name?: string };
      this._logger.warn('email.smtp_verify_failed', {
        errorCode: code,
        errorName: name,
      });
    }
  }
}
