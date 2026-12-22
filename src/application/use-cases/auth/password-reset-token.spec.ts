import {
  PASSWORD_RESET_TOKEN_TTL_MINUTES,
  generatePasswordResetToken,
  hashPasswordResetToken,
  isWellFormedPasswordResetToken,
} from './password-reset-token';

describe('password reset token', () => {
  it('lives for 30 minutes', () => {
    expect(PASSWORD_RESET_TOKEN_TTL_MINUTES).toBe(30);
  });

  it('generates a 43 character base64url token, different on each call', () => {
    const first = generatePasswordResetToken();
    const second = generatePasswordResetToken();

    expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(second).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(first).not.toBe(second);
  });

  it('hashes a token with sha256 in hexadecimal', () => {
    expect(hashPasswordResetToken('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('accepts a generated token', () => {
    expect(isWellFormedPasswordResetToken(generatePasswordResetToken())).toBe(
      true,
    );
  });

  it.each([
    ['empty', ''],
    ['42 characters', 'a'.repeat(42)],
    ['44 characters', 'a'.repeat(44)],
    ['a plus sign', `${'a'.repeat(42)}+`],
    ['a slash', `${'a'.repeat(42)}/`],
    ['an equals sign', `${'a'.repeat(42)}=`],
    ['a space', `${'a'.repeat(42)} `],
    ['surrounding spaces', ` ${'a'.repeat(43)} `],
    ['a trailing newline', `${'a'.repeat(43)}\n`],
  ])('rejects a value with %s', (_description, value) => {
    expect(isWellFormedPasswordResetToken(value)).toBe(false);
  });
});
