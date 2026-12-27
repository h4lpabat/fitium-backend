import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { AppLogger } from 'src/application/shared/app-logger';
import { deriveLoginFingerprintKey } from 'src/application/use-cases/auth/login-fingerprint';
import { LoginUseCase } from 'src/application/use-cases/auth/login.use-case';
import { RefreshTokenUseCase } from 'src/application/use-cases/auth/refresh-token.use-case';
import { RegisterAdminUseCase } from 'src/application/use-cases/auth/register-admin.use-case';
import { ChangePasswordUseCase } from 'src/application/use-cases/user/change-password.use-case';
import { TOKEN_SERVICE, TokenService } from 'src/domain/services/token.service';
import { PrismaUserRepository } from 'src/infrastructure/persistence/prisma/prisma-user.repository';
import { PrismaUserSessionRepository } from 'src/infrastructure/persistence/prisma/prisma-user-session.repository';
import { BcryptPasswordHasher } from 'src/infrastructure/services/bcrypt-password-hasher.service';
import { JwtTokenService } from 'src/infrastructure/services/jwt-token.service';
import { PrismaModule } from 'src/prisma/prisma.module';
import { UserController } from '../controllers/user.controller';
import { ChangeUserStatusUseCase } from 'src/application/use-cases/user/change-user-status.use-case';
import { LogoutUseCase } from 'src/application/use-cases/auth/logout.use-case';
import { RequestPasswordResetUseCase } from 'src/application/use-cases/auth/request-password-reset.use-case';
import { ResetPasswordUseCase } from 'src/application/use-cases/auth/reset-password.use-case';
import { EmailSender } from 'src/application/ports/email-sender';
import { ConsoleEmailSender } from 'src/infrastructure/email/console-email-sender';
import {
  EmailConfig,
  resolveEmailConfig,
} from 'src/infrastructure/email/email-config';
import { SmtpEmailSender } from 'src/infrastructure/email/smtp-email-sender';
import { PrismaPasswordResetTokenRepository } from 'src/infrastructure/persistence/prisma/prisma-password-reset-token.repository';

/**
 * Clave de las huellas de login de los logs (`auth.login.failed`).
 * - `LOG_FINGERPRINT_KEY` (si tiene contenido): clave propia. Soporte puede
 *   calcular la huella de un correo para buscarlo en los logs sin conocer el
 *   secreto que firma los tokens, y rotar el secreto JWT no cambia las huellas.
 * - Si no: derivada (HMAC con etiqueta propia) de `JWT_ACCESS_SECRET`, nunca
 *   el secreto en claro.
 */
function resolveLoginFingerprintKey(config: ConfigService): string {
  const dedicated = config.get<string>('LOG_FINGERPRINT_KEY');
  if (typeof dedicated === 'string' && dedicated.trim().length > 0) {
    return dedicated;
  }
  return deriveLoginFingerprintKey(config.getOrThrow('JWT_ACCESS_SECRET'));
}

/** Email settings, resolved once when the module is built. */
const EMAIL_CONFIG = Symbol('EMAIL_CONFIG');

@Module({
  imports: [
    PrismaModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow('JWT_ACCESS_SECRET'),
        signOptions: {
          expiresIn: config.get('JWT_ACCESS_EXPIRES_IN', '15m'),
        },
      }),
    }),
  ],
  providers: [
    BcryptPasswordHasher,
    {
      provide: TOKEN_SERVICE,
      useClass: JwtTokenService,
    },
    {
      // A bad or incomplete configuration stops the application at startup.
      provide: EMAIL_CONFIG,
      useFactory: () => resolveEmailConfig(process.env),
    },
    {
      provide: EmailSender,
      useFactory: (config: EmailConfig, logger: AppLogger) =>
        config.kind === 'smtp'
          ? new SmtpEmailSender(config.smtp, logger)
          : new ConsoleEmailSender(logger),
      inject: [EMAIL_CONFIG, AppLogger],
    },
    {
      // Must stay a singleton: it tracks the requests in progress.
      provide: RequestPasswordResetUseCase,
      useFactory: (
        userRepository: PrismaUserRepository,
        tokenRepository: PrismaPasswordResetTokenRepository,
        emailSender: EmailSender,
        logger: AppLogger,
        config: EmailConfig,
      ) =>
        new RequestPasswordResetUseCase(
          userRepository,
          tokenRepository,
          emailSender,
          logger,
          config.appPublicUrl,
        ),
      inject: [
        PrismaUserRepository,
        PrismaPasswordResetTokenRepository,
        EmailSender,
        AppLogger,
        EMAIL_CONFIG,
      ],
    },
    {
      provide: ResetPasswordUseCase,
      useFactory: (
        tokenRepository: PrismaPasswordResetTokenRepository,
        passwordHasher: BcryptPasswordHasher,
        logger: AppLogger,
      ) => new ResetPasswordUseCase(tokenRepository, passwordHasher, logger),
      inject: [
        PrismaPasswordResetTokenRepository,
        BcryptPasswordHasher,
        AppLogger,
      ],
    },
    {
      provide: RegisterAdminUseCase,
      useFactory: (
        userRepository: PrismaUserRepository,
        passwordHasher: BcryptPasswordHasher,
        logger: AppLogger,
      ) => new RegisterAdminUseCase(userRepository, passwordHasher, logger),
      inject: [PrismaUserRepository, BcryptPasswordHasher, AppLogger],
    },
    {
      provide: LoginUseCase,
      useFactory: (
        userRepository: PrismaUserRepository,
        sessionRepository: PrismaUserSessionRepository,
        passwordHasher: BcryptPasswordHasher,
        tokenService: TokenService,
        logger: AppLogger,
        config: ConfigService,
      ) =>
        new LoginUseCase(
          userRepository,
          sessionRepository,
          passwordHasher,
          tokenService,
          logger,
          resolveLoginFingerprintKey(config),
        ),
      inject: [
        PrismaUserRepository,
        PrismaUserSessionRepository,
        BcryptPasswordHasher,
        TOKEN_SERVICE,
        AppLogger,
        ConfigService,
      ],
    },
    {
      provide: LogoutUseCase,
      useFactory: (
        sessionRepository: PrismaUserSessionRepository,
        logger: AppLogger,
      ) => new LogoutUseCase(sessionRepository, logger),
      inject: [PrismaUserSessionRepository, AppLogger],
    },
    {
      provide: RefreshTokenUseCase,
      useFactory: (
        userRepository: PrismaUserRepository,
        sessionRepository: PrismaUserSessionRepository,
        tokenService: TokenService,
        logger: AppLogger,
      ) =>
        new RefreshTokenUseCase(
          userRepository,
          sessionRepository,
          tokenService,
          logger,
        ),
      inject: [
        PrismaUserRepository,
        PrismaUserSessionRepository,
        TOKEN_SERVICE,
        AppLogger,
      ],
    },
    {
      provide: ChangePasswordUseCase,
      useFactory: (
        userRepository: PrismaUserRepository,
        passwordHasher: BcryptPasswordHasher,
        logger: AppLogger,
      ) => new ChangePasswordUseCase(userRepository, passwordHasher, logger),
      inject: [PrismaUserRepository, BcryptPasswordHasher, AppLogger],
    },
    {
      provide: ChangeUserStatusUseCase,
      useFactory: (userRepository: PrismaUserRepository, logger: AppLogger) =>
        new ChangeUserStatusUseCase(userRepository, logger),
      inject: [PrismaUserRepository, AppLogger],
    },
  ],
  controllers: [UserController],
  exports: [TOKEN_SERVICE],
})
export class UserModule {}
