import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtAuthGuard } from 'src/api/guards/jwt-auth.guard';
import { AuthErrorCode } from 'src/application/errors/error-codes';
import { FakeAppLogger } from 'src/application/shared/testing/fake-app-logger';
import { PasswordHasher } from 'src/domain/services/password-hasher.service';
import { PrismaUserRepository } from 'src/infrastructure/persistence/prisma/prisma-user.repository';
import { PrismaUserSessionRepository } from 'src/infrastructure/persistence/prisma/prisma-user-session.repository';
import { ChangePasswordUseCase } from '../user/change-password.use-case';
import { ChangeUserStatusUseCase } from '../user/change-user-status.use-case';
import { LoginOutput } from './dtos/login.output';
import { LoginUseCase } from './login.use-case';
import { LogoutUseCase } from './logout.use-case';
import { RefreshTokenUseCase } from './refresh-token.use-case';
import {
  FakeTokenService,
  InMemoryUserRepository,
  InMemoryUserSessionRepository,
  OTHER_USER_ID,
  USER_ID,
  makeRow,
} from './testing/auth-fakes-spec';

// Login, refresh, logout, revocations and guard working together over the same
// in-memory data: what each device of one user experiences.

const CURRENT = 'Actual123!';

class PlainHasher implements PasswordHasher {
  async hash(password: string): Promise<string> {
    return `$2b$10$fakehash:${password}`;
  }

  async compare(password: string, hash: string): Promise<boolean> {
    return hash === `$2b$10$fakehash:${password}`;
  }
}

function setup() {
  const tokens = new FakeTokenService();
  const users = new InMemoryUserRepository(
    makeRow({ passwordHash: `$2b$10$fakehash:${CURRENT}`, tokenVersion: 2 }),
    [makeRow({ id: OTHER_USER_ID, email: 'admin@example.com' })],
  );
  const sessions = new InMemoryUserSessionRepository(users);
  const hasher = new PlainHasher();
  const logger = new FakeAppLogger();
  const loginUseCase = new LoginUseCase(
    users,
    sessions,
    hasher,
    tokens,
    logger,
    'clave-huella-spec',
  );
  const refreshUseCase = new RefreshTokenUseCase(
    users,
    sessions,
    tokens,
    logger,
  );
  const logoutUseCase = new LogoutUseCase(sessions, logger);
  const guard = new JwtAuthGuard(
    tokens,
    { getAllAndOverride: () => false } as unknown as Reflector,
    users as unknown as PrismaUserRepository,
    sessions as unknown as PrismaUserSessionRepository,
    logger,
  );

  const login = async (): Promise<LoginOutput> =>
    (
      await loginUseCase.execute({
        email: 'ana@example.com',
        password: CURRENT,
      })
    ).getValue();

  const refresh = ({ refreshToken }: LoginOutput) =>
    refreshUseCase.execute({ refreshToken });

  const logout = ({ accessToken }: LoginOutput) => {
    const { sub, sessionId } = tokens.verify(accessToken);
    return logoutUseCase.execute(sub, sessionId);
  };

  /** 'allowed' or the error code the guard answers with. */
  const access = async ({ accessToken }: LoginOutput): Promise<string> => {
    const request = { headers: { authorization: `Bearer ${accessToken}` } };
    const context = {
      getHandler: () => undefined,
      getClass: () => undefined,
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;

    return guard.canActivate(context).then(
      () => 'allowed',
      (error: { code: string }) => error.code,
    );
  };

  return {
    users,
    sessions,
    hasher,
    logger,
    login,
    refresh,
    logout,
    access,
  };
}

describe('Sessions on several devices', () => {
  afterEach(() => jest.useRealTimers());

  it('two devices of the same user both keep access and refresh', async () => {
    const { login, refresh, access } = setup();
    const desktop = await login();
    const phone = await login();

    expect(await access(desktop)).toBe('allowed');
    expect(await access(phone)).toBe('allowed');

    const renewedDesktop = (await refresh(desktop)).getValue();
    const renewedPhone = (await refresh(phone)).getValue();
    expect(await access(renewedDesktop)).toBe('allowed');
    expect(await access(renewedPhone)).toBe('allowed');
  });

  it('logout on one device takes effect at once and leaves the other logged in', async () => {
    const { login, logout, refresh, access } = setup();
    const desktop = await login();
    const phone = await login();
    expect(await access(desktop)).toBe('allowed');

    expect((await logout(desktop)).isSuccess()).toBe(true);

    expect(await access(desktop)).toBe(AuthErrorCode.INVALID_TOKEN);
    expect((await refresh(desktop)).getError().code).toBe(
      AuthErrorCode.SESSION_REVOKED,
    );
    expect(await access(phone)).toBe('allowed');
    expect((await refresh(phone)).isSuccess()).toBe(true);
  });

  it('refresh reuse on one device closes it and leaves the other logged in', async () => {
    const { login, refresh, access } = setup();
    const desktop = await login();
    const phone = await login();
    const renewedDesktop = (await refresh(desktop)).getValue();

    expect((await refresh(desktop)).getError().code).toBe(
      AuthErrorCode.REFRESH_TOKEN_REUSED,
    );

    expect(await access(renewedDesktop)).toBe(AuthErrorCode.INVALID_TOKEN);
    expect(await access(phone)).toBe('allowed');
    expect((await refresh(phone)).isSuccess()).toBe(true);
  });

  it('changing the password closes every device', async () => {
    const { users, hasher, logger, login, refresh, access } = setup();
    const devices = [await login(), await login()];
    for (const device of devices) {
      expect(await access(device)).toBe('allowed');
    }

    const changed = await new ChangePasswordUseCase(
      users,
      hasher,
      logger,
    ).execute(USER_ID, { currentPassword: CURRENT, newPassword: 'Nueva456!' });

    expect(changed.isSuccess()).toBe(true);
    for (const device of devices) {
      expect(await access(device)).toBe(AuthErrorCode.INVALID_TOKEN);
      expect((await refresh(device)).getError().code).toBe(
        AuthErrorCode.SESSION_REVOKED,
      );
    }
  });

  it('deactivating the user closes every device, also after activating it again', async () => {
    const { users, sessions, logger, login, refresh, access } = setup();
    const devices = [await login(), await login()];
    const changeStatus = new ChangeUserStatusUseCase(users, logger);
    const target = { targetUserId: USER_ID, actorUserId: OTHER_USER_ID };

    await changeStatus.execute({ ...target, isActive: false });
    for (const device of devices) {
      expect(await access(device)).toBe(AuthErrorCode.INACTIVE_ACCOUNT);
      expect((await refresh(device)).getError().code).toBe(
        AuthErrorCode.INACTIVE_ACCOUNT,
      );
    }

    await changeStatus.execute({ ...target, isActive: true });
    for (const device of devices) {
      expect(await access(device)).toBe(AuthErrorCode.INVALID_TOKEN);
      expect((await refresh(device)).getError().code).toBe(
        AuthErrorCode.SESSION_REVOKED,
      );
    }

    // The next login cleans up the outdated sessions.
    const fresh = await login();
    expect(await access(fresh)).toBe('allowed');
    expect(sessions.rows.size).toBe(1);
  });

  it('the sixth login closes only the least recently used session', async () => {
    jest.useFakeTimers({ now: new Date('2026-12-27T10:00:00.000Z') });
    const { sessions, login, refresh, access } = setup();
    const devices: LoginOutput[] = [];
    for (let i = 0; i < 5; i++) {
      devices.push(await login());
      jest.advanceTimersByTime(60_000);
    }
    // The oldest login refreshes: now the second one is the least recent.
    devices[0] = (await refresh(devices[0])).getValue();
    jest.advanceTimersByTime(60_000);

    const sixth = await login();

    expect(sessions.rows.size).toBe(5);
    expect(await access(devices[1])).toBe(AuthErrorCode.INVALID_TOKEN);
    for (const device of [devices[0], ...devices.slice(2), sixth]) {
      expect(await access(device)).toBe('allowed');
    }
  });
});
