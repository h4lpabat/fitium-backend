export interface OutgoingEmail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/**
 * Outgoing email port. Abstract class so it can be used as a Nest injection
 * token. `send` throws on technical failure.
 */
export abstract class EmailSender {
  abstract send(email: OutgoingEmail): Promise<void>;
}
