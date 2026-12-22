import { ApplicationError } from 'src/application/errors/application.error';
import { fromRepositoryError } from 'src/application/errors/error.mapper';
import { EmailSender, OutgoingEmail } from 'src/application/ports/email-sender';
import { AppLogger } from 'src/application/shared/app-logger';
import { logSafely } from 'src/application/shared/log-safely';
import { PasswordResetTokenRepository } from 'src/domain/repositories/password-reset-token.repository';
import { UserRepository } from 'src/domain/repositories/user.repository';
import { Result } from 'src/shared/result';
import {
  buildPasswordResetEmail,
  buildPasswordResetLink,
} from './password-reset-email';
import {
  PASSWORD_RESET_TOKEN_TTL_MINUTES,
  generatePasswordResetToken,
  hashPasswordResetToken,
} from './password-reset-token';

export const PASSWORD_RESET_NEUTRAL_MESSAGE =
  'Si el correo está registrado, te enviamos un enlace para restablecer la contraseña.';
export const PASSWORD_RESET_COOLDOWN_SECONDS = 60;

export interface RequestPasswordResetInput {
  email: string;
}

export interface RequestPasswordResetOutput {
  message: string;
}

/**
 * Emails a single-use password reset link. The answer is the same whether or
 * not the email belongs to an active user, so it cannot be used to enumerate
 * accounts.
 */
export class RequestPasswordResetUseCase {
  /**
   * Users with a request in progress. The cooldown reads then writes, so
   * without this a burst of parallel requests would send one email each.
   * Scoped to this process: the use case must be a singleton.
   */
  private readonly _usersInProgress = new Set<string>();

  constructor(
    private readonly _users: UserRepository,
    private readonly _tokens: PasswordResetTokenRepository,
    private readonly _emailSender: EmailSender,
    private readonly _logger: AppLogger,
    private readonly _appPublicUrl: string,
    private readonly _clock: () => Date = () => new Date(),
  ) {}

  async execute(
    input: RequestPasswordResetInput,
  ): Promise<Result<RequestPasswordResetOutput, ApplicationError>> {
    const email = input.email?.trim().toLowerCase() ?? '';

    const userResult = await this._users.findByEmail(email);
    if (userResult.isFailure()) {
      return Result.fail(fromRepositoryError(userResult.getError()));
    }

    const user = userResult.getValue();
    if (!user || !user.isActive || this._usersInProgress.has(user.id!)) {
      return this.neutralResult();
    }

    const userId = user.id!;
    this._usersInProgress.add(userId);
    try {
      return await this.issueAndSend(userId, user.email);
    } finally {
      this._usersInProgress.delete(userId);
    }
  }

  private async issueAndSend(
    userId: string,
    recipient: string,
  ): Promise<Result<RequestPasswordResetOutput, ApplicationError>> {
    const now = this._clock();

    const latestResult = await this._tokens.findLatestIssuedAt(userId);
    if (latestResult.isFailure()) {
      return Result.fail(fromRepositoryError(latestResult.getError()));
    }

    const latestIssuedAt = latestResult.getValue();
    if (
      latestIssuedAt &&
      now.getTime() - latestIssuedAt.getTime() <
        PASSWORD_RESET_COOLDOWN_SECONDS * 1000
    ) {
      return this.neutralResult();
    }

    const token = generatePasswordResetToken();
    const expiresAt = new Date(
      now.getTime() + PASSWORD_RESET_TOKEN_TTL_MINUTES * 60 * 1000,
    );

    const issueResult = await this._tokens.issue(
      userId,
      hashPasswordResetToken(token),
      expiresAt,
      now,
    );
    if (issueResult.isFailure()) {
      return Result.fail(fromRepositoryError(issueResult.getError()));
    }

    logSafely(this._logger, 'info', 'auth.password_reset.requested', () => ({
      userId,
    }));

    // Not awaited: the SMTP round trip would reveal that the email exists.
    void this.sendEmail(
      userId,
      buildPasswordResetEmail(
        recipient,
        buildPasswordResetLink(this._appPublicUrl, token),
      ),
    );

    return this.neutralResult();
  }

  /** Never rejects: there is nobody waiting for this promise. */
  private async sendEmail(userId: string, email: OutgoingEmail): Promise<void> {
    try {
      await this._emailSender.send(email);
    } catch {
      // The error is not logged: SMTP replies often echo the recipient.
      logSafely(
        this._logger,
        'error',
        'auth.password_reset.email_failed',
        () => ({
          userId,
        }),
      );
    }
  }

  private neutralResult(): Result<
    RequestPasswordResetOutput,
    ApplicationError
  > {
    return Result.ok({ message: PASSWORD_RESET_NEUTRAL_MESSAGE });
  }
}
