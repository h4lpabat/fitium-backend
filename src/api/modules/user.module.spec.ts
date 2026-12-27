// @nestjs/jwt y @nestjs/config 12 se distribuyen como ESM y la config de jest
// actual no los transforma (ver jwt-token.service.spec.ts): se sustituyen por
// dobles mínimos con la misma forma que usa UserModule. Este spec comprueba el
// cableado de los casos de uso (AppLogger y clave de huellas), no JWT.
jest.mock('@nestjs/config', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { Global, Module } = require('@nestjs/common');
  const values: Record<string, string> = {
    JWT_ACCESS_SECRET: 'secreto-de-acceso-del-spec',
  };
  class ConfigService {
    get(key: string, fallback?: unknown) {
      return values[key] ?? fallback;
    }
    getOrThrow(key: string) {
      if (!(key in values)) throw new Error(`Falta ${key}`);
      return values[key];
    }
  }
  class ConfigModule {}
  Global()(ConfigModule);
  Module({ providers: [ConfigService], exports: [ConfigService] })(
    ConfigModule,
  );
  return { ConfigService, ConfigModule };
});

jest.mock('@nestjs/jwt', () => {
  class JwtService {}
  class JwtModule {
    static registerAsync() {
      return {
        module: JwtModule,
        providers: [{ provide: JwtService, useValue: new JwtService() }],
        exports: [JwtService],
      };
    }
  }
  return { JwtService, JwtModule };
});

import { ConfigModule, ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { AppLogger } from 'src/application/shared/app-logger';
import { FakeAppLogger } from 'src/application/shared/testing/fake-app-logger';
import { deriveLoginFingerprintKey } from 'src/application/use-cases/auth/login-fingerprint';
import { LoginUseCase } from 'src/application/use-cases/auth/login.use-case';
import { LogoutUseCase } from 'src/application/use-cases/auth/logout.use-case';
import { RefreshTokenUseCase } from 'src/application/use-cases/auth/refresh-token.use-case';
import { RegisterAdminUseCase } from 'src/application/use-cases/auth/register-admin.use-case';
import { RequestPasswordResetUseCase } from 'src/application/use-cases/auth/request-password-reset.use-case';
import { ResetPasswordUseCase } from 'src/application/use-cases/auth/reset-password.use-case';
import { EmailSender } from 'src/application/ports/email-sender';
import { ConsoleEmailSender } from 'src/infrastructure/email/console-email-sender';
import { SmtpEmailSender } from 'src/infrastructure/email/smtp-email-sender';
import { PrismaPasswordResetTokenRepository } from 'src/infrastructure/persistence/prisma/prisma-password-reset-token.repository';
import { PrismaUserSessionRepository } from 'src/infrastructure/persistence/prisma/prisma-user-session.repository';
import { BcryptPasswordHasher } from 'src/infrastructure/services/bcrypt-password-hasher.service';
import { UserController } from '../controllers/user.controller';
import { ChangePasswordUseCase } from 'src/application/use-cases/user/change-password.use-case';
import { ChangeUserStatusUseCase } from 'src/application/use-cases/user/change-user-status.use-case';
import { LoggingModule } from 'src/infrastructure/logging/logging.module';
import { PrismaService } from 'src/prisma/prisma.service';
import { UserModule } from './user.module';

const JWT_ACCESS_SECRET = 'secreto-de-acceso-del-spec';

// The email settings are read from process.env: every test starts without them
// so the result does not depend on the machine running it.
const EMAIL_VARIABLES = [
  'NODE_ENV',
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_USER',
  'SMTP_PASSWORD',
  'MAIL_FROM',
  'APP_PUBLIC_URL',
];
const originalEnv = { ...process.env };

function clearEmailEnv(): void {
  for (const name of EMAIL_VARIABLES) delete process.env[name];
}

beforeAll(clearEmailEnv);

afterAll(() => {
  for (const name of EMAIL_VARIABLES) {
    if (originalEnv[name] === undefined) delete process.env[name];
    else process.env[name] = originalEnv[name];
  }
});

/**
 * Humo de inyección de dependencias (sin BD) del módulo de usuarios/auth:
 * cada caso de uso recibe el AppLogger global y LoginUseCase la clave de
 * huellas derivada de JWT_ACCESS_SECRET (no el secreto en claro).
 */
describe('UserModule (DI)', () => {
  let moduleRef: TestingModule;
  const logger = new FakeAppLogger();

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [ConfigModule, LoggingModule, UserModule],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      .overrideProvider(AppLogger)
      .useValue(logger)
      .compile();
  });

  afterAll(async () => {
    await moduleRef?.close();
  });

  it.each([
    [LoginUseCase, '_logger'],
    [LogoutUseCase, 'logger'],
    [RefreshTokenUseCase, '_logger'],
    [RegisterAdminUseCase, '_logger'],
    [ChangePasswordUseCase, '_logger'],
    [ChangeUserStatusUseCase, 'logger'],
    [RequestPasswordResetUseCase, '_logger'],
    [ResetPasswordUseCase, '_logger'],
  ] as const)('%p recibe el AppLogger global', (useCase, field) => {
    const instance = moduleRef.get(useCase);

    expect(instance).toBeInstanceOf(useCase);
    expect(Reflect.get(instance, field)).toBe(logger);
  });

  it.each([
    [LoginUseCase, '_sessionRepository'],
    [RefreshTokenUseCase, '_sessionRepository'],
    [LogoutUseCase, 'sessionRepository'],
  ] as const)('%p receives the shared session repository', (useCase, field) => {
    const sessions = moduleRef.get(PrismaUserSessionRepository, {
      strict: false,
    });

    expect(sessions).toBeInstanceOf(PrismaUserSessionRepository);
    expect(Reflect.get(moduleRef.get(useCase), field)).toBe(sessions);
  });

  it('LoginUseCase recibe la clave de huellas derivada, no el secreto JWT', () => {
    const key = Reflect.get(moduleRef.get(LoginUseCase), '_fingerprintKey');

    expect(key).toBe(deriveLoginFingerprintKey(JWT_ACCESS_SECRET));
    expect(key).not.toBe(JWT_ACCESS_SECRET);
  });
});

describe('UserModule: clave de huellas de login', () => {
  async function fingerprintKeyWith(values: Record<string, string>) {
    const moduleRef = await Test.createTestingModule({
      imports: [ConfigModule, LoggingModule, UserModule],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      .overrideProvider(ConfigService)
      .useValue({
        get: (key: string) => values[key],
        getOrThrow: (key: string) => {
          if (!(key in values)) throw new Error(`Falta ${key}`);
          return values[key];
        },
      })
      .compile();
    try {
      return Reflect.get(moduleRef.get(LoginUseCase), '_fingerprintKey');
    } finally {
      await moduleRef.close();
    }
  }

  it('usa LOG_FINGERPRINT_KEY si está definida (independiente del secreto JWT)', async () => {
    const key = await fingerprintKeyWith({
      JWT_ACCESS_SECRET,
      LOG_FINGERPRINT_KEY: 'clave-dedicada-de-huellas',
    });

    expect(key).toBe('clave-dedicada-de-huellas');
  });

  it.each([
    ['vacía', ''],
    ['solo espacios', '   '],
  ])(
    'LOG_FINGERPRINT_KEY %s → se deriva de JWT_ACCESS_SECRET',
    async (_label, value) => {
      const key = await fingerprintKeyWith({
        JWT_ACCESS_SECRET,
        LOG_FINGERPRINT_KEY: value,
      });

      expect(key).toBe(deriveLoginFingerprintKey(JWT_ACCESS_SECRET));
    },
  );

  it('sin LOG_FINGERPRINT_KEY → se deriva de JWT_ACCESS_SECRET', async () => {
    const key = await fingerprintKeyWith({ JWT_ACCESS_SECRET });

    expect(key).toBe(deriveLoginFingerprintKey(JWT_ACCESS_SECRET));
  });
});

describe('UserModule: password reset wiring', () => {
  const smtpEnv = {
    SMTP_HOST: 'mail-host.invalid',
    SMTP_PORT: '587',
    SMTP_USER: 'mail-login',
    SMTP_PASSWORD: 'z'.repeat(16),
    MAIL_FROM: 'Fitium <no-reply@example.test>',
    APP_PUBLIC_URL: 'https://app.example.test',
  };

  function compileWith(env: Record<string, string>) {
    clearEmailEnv();
    Object.assign(process.env, env);
    return Test.createTestingModule({
      imports: [ConfigModule, LoggingModule, UserModule],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      .compile();
  }

  afterEach(clearEmailEnv);

  it.each([
    ['console', {}, ConsoleEmailSender, 'http://localhost:5173'],
    ['SMTP', smtpEnv, SmtpEmailSender, 'https://app.example.test'],
  ] as const)(
    'uses the %s email sender and the configured public URL',
    async (_label, env, senderClass, appPublicUrl) => {
      const moduleRef = await compileWith(env);
      try {
        const sender = moduleRef.get(EmailSender);
        const useCase = moduleRef.get(RequestPasswordResetUseCase);

        expect(sender).toBeInstanceOf(senderClass);
        expect(Reflect.get(useCase, '_emailSender')).toBe(sender);
        expect(Reflect.get(useCase, '_appPublicUrl')).toBe(appPublicUrl);
      } finally {
        await moduleRef.close();
      }
    },
  );

  it('warns at startup that the console sender is active', async () => {
    const logger = new FakeAppLogger();
    clearEmailEnv();
    const moduleRef = await Test.createTestingModule({
      imports: [ConfigModule, LoggingModule, UserModule],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      .overrideProvider(AppLogger)
      .useValue(logger)
      .compile();
    try {
      await moduleRef.init();

      expect(logger.findAll('email.console_sender_active')).toHaveLength(1);
    } finally {
      await moduleRef.close();
    }
  });

  it('fails at startup when the email settings are incomplete', async () => {
    await expect(
      compileWith({ SMTP_HOST: 'mail-host.invalid' }),
    ).rejects.toThrow('Missing required environment variables');
  });

  it('injects the token repository and the password hasher', async () => {
    const moduleRef = await compileWith({});
    try {
      const tokens = moduleRef.get(PrismaPasswordResetTokenRepository, {
        strict: false,
      });
      const requestReset = moduleRef.get(RequestPasswordResetUseCase);
      const reset = moduleRef.get(ResetPasswordUseCase);

      expect(tokens).toBeInstanceOf(PrismaPasswordResetTokenRepository);
      expect(Reflect.get(requestReset, '_tokens')).toBe(tokens);
      expect(Reflect.get(reset, '_tokens')).toBe(tokens);
      expect(Reflect.get(reset, '_passwordHasher')).toBeInstanceOf(
        BcryptPasswordHasher,
      );
    } finally {
      await moduleRef.close();
    }
  });

  it('keeps a single RequestPasswordResetUseCase (in-progress guard)', async () => {
    const moduleRef = await compileWith({});
    try {
      const useCase = moduleRef.get(RequestPasswordResetUseCase);
      const controller = moduleRef.get(UserController);

      expect(moduleRef.get(RequestPasswordResetUseCase)).toBe(useCase);
      expect(Reflect.get(controller, '_requestPasswordResetUseCase')).toBe(
        useCase,
      );
    } finally {
      await moduleRef.close();
    }
  });
});
