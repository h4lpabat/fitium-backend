import { FakeAppLogger } from 'src/application/shared/testing/fake-app-logger';
import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ApplicationError } from 'src/application/errors/application.error';
import { AuthErrorCode } from 'src/application/errors/error-codes';
import { LoginUseCase } from 'src/application/use-cases/auth/login.use-case';
import {
  FakeTokenService,
  InMemoryUserRepository,
  makeRow,
} from 'src/application/use-cases/auth/testing/auth-fakes-spec';
import { PasswordHasher } from 'src/domain/services/password-hasher.service';
import { PrismaUserRepository } from 'src/infrastructure/persistence/prisma/prisma-user.repository';
import { JwtAuthGuard } from './jwt-auth.guard';

class AcceptingHasher implements PasswordHasher {
  async hash(password: string): Promise<string> {
    return `$2b$10$fakehashfakehashfakehash${password.length}`;
  }

  async compare(): Promise<boolean> {
    return true;
  }
}

function contextWithBearer(token: string): ExecutionContext {
  const request = { headers: { authorization: `Bearer ${token}` } };
  return {
    getHandler: () => undefined,
    getClass: () => undefined,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

describe('JwtAuthGuard (una sola sesión activa)', () => {
  it('tras un segundo login, el access token del dispositivo anterior se rechaza', async () => {
    const tokens = new FakeTokenService();
    const repo = new InMemoryUserRepository(makeRow({ tokenVersion: 2 }));
    const login = new LoginUseCase(
      repo,
      new AcceptingHasher(),
      tokens,
      new FakeAppLogger(),
      'clave-huella-spec',
    );
    const reflector = {
      getAllAndOverride: () => false,
    } as unknown as Reflector;
    const guard = new JwtAuthGuard(
      tokens,
      reflector,
      repo as unknown as PrismaUserRepository,
    );
    const credentials = { email: 'ana@example.com', password: 'x' };

    const deviceA = (await login.execute(credentials)).getValue();
    await expect(
      guard.canActivate(contextWithBearer(deviceA.accessToken)),
    ).resolves.toBe(true);

    const deviceB = (await login.execute(credentials)).getValue();

    const rejection = await guard
      .canActivate(contextWithBearer(deviceA.accessToken))
      .catch((error: unknown) => error);
    expect(rejection).toBeInstanceOf(ApplicationError);
    expect((rejection as ApplicationError).kind).toBe('UNAUTHORIZED');
    expect((rejection as ApplicationError).code).toBe(
      AuthErrorCode.INVALID_TOKEN,
    );

    await expect(
      guard.canActivate(contextWithBearer(deviceB.accessToken)),
    ).resolves.toBe(true);
  });
});
