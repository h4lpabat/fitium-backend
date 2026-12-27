import { UserSession } from './user-session.entity';

const SESSION_ID = '5b0e7c1d-2f3a-4b5c-9d6e-7f8091a2b3c4';
const USER_ID = '7f1c2a54-3b9e-4c1d-8e2f-0a1b2c3d4e5f';
const HASH = 'a'.repeat(64);
const NEW_HASH = 'b'.repeat(64);
const NOW = new Date('2026-12-27T10:00:00.000Z');
const LATER = new Date('2026-12-27T11:00:00.000Z');
const EXPIRES_AT = new Date('2027-01-03T10:00:00.000Z');

const validProps = {
  id: SESSION_ID,
  userId: USER_ID,
  tokenVersion: 3,
  refreshTokenHash: HASH,
  expiresAt: EXPIRES_AT,
};

describe('UserSession', () => {
  it('create() opens a session that counts as used at the moment it is created', () => {
    const session = UserSession.create(validProps, NOW).getValue();

    expect(session.id).toBe(SESSION_ID);
    expect(session.userId).toBe(USER_ID);
    expect(session.tokenVersion).toBe(3);
    expect(session.refreshTokenHash).toBe(HASH);
    expect(session.expiresAt).toEqual(EXPIRES_AT);
    expect(session.createdAt).toEqual(NOW);
    expect(session.lastUsedAt).toEqual(NOW);
  });

  it.each([
    ['a session id that is not a UUID', { id: 'nope' }, 'id'],
    ['a user id that is not a UUID', { userId: '' }, 'userId'],
    ['a negative token version', { tokenVersion: -1 }, 'tokenVersion'],
    ['a fractional token version', { tokenVersion: 1.5 }, 'tokenVersion'],
    [
      'a hash that is not a sha256',
      { refreshTokenHash: 'short' },
      'refreshTokenHash',
    ],
    ['an invalid expiration', { expiresAt: new Date(NaN) }, 'expiresAt'],
    [
      'an expiration that is not in the future',
      { expiresAt: NOW },
      'expiresAt',
    ],
  ])('create() rejects %s', (_label, override, field) => {
    const result = UserSession.create({ ...validProps, ...override }, NOW);

    expect(result.isFailure()).toBe(true);
    expect(result.getError().code).toBe('VALIDATION');
    expect(result.getError().details).toEqual({ field });
  });

  it('renew() replaces the hash, extends the session and marks it as used, without mutating the original', () => {
    const session = UserSession.create(validProps, NOW).getValue();
    const extended = new Date('2027-01-03T11:00:00.000Z');

    const renewed = session.renew(NEW_HASH, extended, LATER).getValue();

    expect(renewed.refreshTokenHash).toBe(NEW_HASH);
    expect(renewed.expiresAt).toEqual(extended);
    expect(renewed.lastUsedAt).toEqual(LATER);
    expect(renewed.id).toBe(SESSION_ID);
    expect(renewed.userId).toBe(USER_ID);
    expect(renewed.tokenVersion).toBe(3);
    expect(renewed.createdAt).toEqual(NOW);
    expect(session.refreshTokenHash).toBe(HASH);
    expect(session.lastUsedAt).toEqual(NOW);
  });

  it('renew() rejects an invalid hash or a past expiration', () => {
    const session = UserSession.create(validProps, NOW).getValue();

    expect(session.renew('short', EXPIRES_AT, LATER).isFailure()).toBe(true);
    expect(session.renew(NEW_HASH, NOW, LATER).isFailure()).toBe(true);
  });

  it('isExpired() is true from the expiration instant onwards', () => {
    const session = UserSession.create(validProps, NOW).getValue();

    expect(session.isExpired(new Date(EXPIRES_AT.getTime() - 1))).toBe(false);
    expect(session.isExpired(EXPIRES_AT)).toBe(true);
  });

  it('rehydrate() accepts stored data that create() would reject', () => {
    const session = UserSession.rehydrate({
      ...validProps,
      expiresAt: new Date('2020-01-01T00:00:00.000Z'),
      createdAt: new Date('2019-12-25T00:00:00.000Z'),
      lastUsedAt: new Date('2019-12-26T00:00:00.000Z'),
    });

    expect(session.isExpired(NOW)).toBe(true);
    expect(session.lastUsedAt).toEqual(new Date('2019-12-26T00:00:00.000Z'));
  });
});
