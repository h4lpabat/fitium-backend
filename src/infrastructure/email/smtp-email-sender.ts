import * as nodemailer from 'nodemailer';
import { EmailSender, OutgoingEmail } from 'src/application/ports/email-sender';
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
}

type SmtpTransportFactory = (options: SmtpTransportOptions) => SmtpTransport;

/** Port 465 speaks TLS from the start; other ports upgrade with STARTTLS. */
const IMPLICIT_TLS_PORT = 465;

export class SmtpEmailSender extends EmailSender {
  private readonly _transport: SmtpTransport;
  private readonly _from: string;

  constructor(
    config: SmtpConfig,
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

  async send(email: OutgoingEmail): Promise<void> {
    await this._transport.sendMail({
      from: this._from,
      to: email.to,
      subject: email.subject,
      text: email.text,
      html: email.html,
    });
  }
}
