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
import { ChangePasswordUseCase } from 'src/application/use-cases/user/change-password.use-case';
import { ChangeUserStatusUseCase } from 'src/application/use-cases/user/change-user-status.use-case';
import { LoggingModule } from 'src/infrastructure/logging/logging.module';
import { PrismaService } from 'src/prisma/prisma.service';
import { UserModule } from './user.module';

const JWT_ACCESS_SECRET = 'secreto-de-acceso-del-spec';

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
  ] as const)('%p recibe el AppLogger global', (useCase, field) => {
    const instance = moduleRef.get(useCase);

    expect(instance).toBeInstanceOf(useCase);
    expect(Reflect.get(instance, field)).toBe(logger);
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
