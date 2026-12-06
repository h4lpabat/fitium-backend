import { User } from 'src/domain/entities/user.entity';
import { PrismaService } from 'src/prisma/prisma.service';
import { PrismaUserRepository } from './prisma-user.repository';

const USER_ID = '7f1c2a54-3b9e-4c1d-8e2f-0a1b2c3d4e5f';
const OLD_PASSWORD_HASH =
  '$2b$10$abcdefghijklmnopqrstuvabcdefghijklmnopqrstuvwxyz0123';
const NEW_PASSWORD_HASH =
  '$2b$10$zyxwvutsrqponmlkjihgfezyxwvutsrqponmlkjihgfe9876';
const REFRESH_HASH = 'a'.repeat(64);

function record(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: USER_ID,
    name: 'Ana Pérez',
    email: 'ana@example.com',
    passwordHash: OLD_PASSWORD_HASH,
    isActive: true,
    hashedRefreshToken: REFRESH_HASH,
    refreshTokenExpiresAt: new Date(Date.now() + 3600_000),
    tokenVersion: 3,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function setup() {
  const delegate = {
    update: jest.fn(),
    updateMany: jest.fn(),
  };
  const prisma = { user: delegate } as unknown as PrismaService;

  return { repository: new PrismaUserRepository(prisma), delegate };
}

describe('PrismaUserRepository (campos de sesión)', () => {
  it('update() no escribe tokenVersion, hashedRefreshToken ni refreshTokenExpiresAt', async () => {
    const { repository, delegate } = setup();
    delegate.update.mockResolvedValue(record());

    const user = User.fromPersistence(record({ tokenVersion: 1 }) as never);
    const result = await repository.update(user);

    expect(result.isSuccess()).toBe(true);
    expect(delegate.update).toHaveBeenCalledTimes(1);
    const args = delegate.update.mock.calls[0][0];
    expect(args.where).toEqual({ id: USER_ID });
    expect(args.data).toEqual({
      name: 'Ana Pérez',
      email: 'ana@example.com',
      passwordHash: OLD_PASSWORD_HASH,
    });
    expect(args.data).not.toHaveProperty('tokenVersion');
    expect(args.data).not.toHaveProperty('hashedRefreshToken');
    expect(args.data).not.toHaveProperty('refreshTokenExpiresAt');
  });

  it('changePasswordAndRevokeSessions escribe contraseña y revocación en una sola sentencia condicionada', async () => {
    const { repository, delegate } = setup();
    delegate.updateMany.mockResolvedValue({ count: 1 });

    const result = await repository.changePasswordAndRevokeSessions(
      USER_ID,
      OLD_PASSWORD_HASH,
      NEW_PASSWORD_HASH,
    );

    expect(result.getValue()).toBe(true);
    expect(delegate.update).not.toHaveBeenCalled();
    expect(delegate.updateMany).toHaveBeenCalledTimes(1);
    expect(delegate.updateMany).toHaveBeenCalledWith({
      where: { id: USER_ID, passwordHash: OLD_PASSWORD_HASH },
      data: {
        passwordHash: NEW_PASSWORD_HASH,
        tokenVersion: { increment: 1 },
        hashedRefreshToken: null,
        refreshTokenExpiresAt: null,
      },
    });
  });

  it('changePasswordAndRevokeSessions devuelve false si la contraseña ya cambió', async () => {
    const { repository, delegate } = setup();
    delegate.updateMany.mockResolvedValue({ count: 0 });

    const result = await repository.changePasswordAndRevokeSessions(
      USER_ID,
      OLD_PASSWORD_HASH,
      NEW_PASSWORD_HASH,
    );

    expect(result.isSuccess()).toBe(true);
    expect(result.getValue()).toBe(false);
  });

  it('startSession incrementa tokenVersion y guarda el hash con CAS sobre la versión (solo usuarios activos)', async () => {
    const { repository, delegate } = setup();
    delegate.updateMany.mockResolvedValue({ count: 1 });
    const expiresAt = new Date(Date.now() + 7 * 24 * 3600_000);

    const result = await repository.startSession(
      USER_ID,
      3,
      REFRESH_HASH,
      expiresAt,
    );

    expect(result.getValue()).toBe(true);
    expect(delegate.updateMany).toHaveBeenCalledWith({
      where: { id: USER_ID, tokenVersion: 3, isActive: true },
      data: {
        tokenVersion: { increment: 1 },
        hashedRefreshToken: REFRESH_HASH,
        refreshTokenExpiresAt: expiresAt,
      },
    });
  });

  it('startSession devuelve false si otro login o revocación cambió la versión', async () => {
    const { repository, delegate } = setup();
    delegate.updateMany.mockResolvedValue({ count: 0 });

    const result = await repository.startSession(
      USER_ID,
      3,
      REFRESH_HASH,
      new Date(Date.now() + 3600_000),
    );

    expect(result.getValue()).toBe(false);
  });

  it('revokeAllSessions condiciona a la versión solo cuando se indica', async () => {
    const { repository, delegate } = setup();
    delegate.updateMany.mockResolvedValue({ count: 1 });

    await repository.revokeAllSessions(USER_ID);
    await repository.revokeAllSessions(USER_ID, 3);

    const data = {
      tokenVersion: { increment: 1 },
      hashedRefreshToken: null,
      refreshTokenExpiresAt: null,
    };
    expect(delegate.updateMany.mock.calls[0][0]).toEqual({
      where: { id: USER_ID },
      data,
    });
    expect(delegate.updateMany.mock.calls[1][0]).toEqual({
      where: { id: USER_ID, tokenVersion: 3 },
      data,
    });
  });
});
