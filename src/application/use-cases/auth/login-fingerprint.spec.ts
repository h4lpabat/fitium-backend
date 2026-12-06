import { createHash, createHmac } from 'node:crypto';
import {
  deriveLoginFingerprintKey,
  loginFingerprint,
} from './login-fingerprint';

const KEY = 'clave-de-prueba-para-huellas';

describe('loginFingerprint', () => {
  it('es un HMAC-SHA256 con clave del identificador normalizado, truncado a 16 hex', () => {
    const expected = createHmac('sha256', KEY)
      .update('ana@example.com', 'utf8')
      .digest('hex')
      .slice(0, 16);

    expect(loginFingerprint('ana@example.com', KEY)).toBe(expected);
    expect(loginFingerprint('ana@example.com', KEY)).toMatch(/^[0-9a-f]{16}$/);
  });

  it('normaliza (trim + minúsculas): variantes del mismo correo dan la misma huella', () => {
    expect(loginFingerprint('  Ana@Example.COM ', KEY)).toBe(
      loginFingerprint('ana@example.com', KEY),
    );
  });

  it('no contiene el correo ni coincide con un sha256 sin clave (no se puede revertir por diccionario sin la clave)', () => {
    const fingerprint = loginFingerprint('ana@example.com', KEY);
    const unkeyed = createHash('sha256')
      .update('ana@example.com')
      .digest('hex');

    expect(fingerprint).not.toContain('ana');
    expect(unkeyed.startsWith(fingerprint)).toBe(false);
  });

  it('depende de la clave', () => {
    expect(loginFingerprint('ana@example.com', KEY)).not.toBe(
      loginFingerprint('ana@example.com', 'otra-clave'),
    );
  });

  it('entrada no string o vacía → huella de la cadena vacía (nunca lanza)', () => {
    const empty = loginFingerprint('', KEY);
    expect(loginFingerprint(undefined as unknown as string, KEY)).toBe(empty);
    expect(loginFingerprint(null as unknown as string, KEY)).toBe(empty);
  });
});

describe('deriveLoginFingerprintKey', () => {
  it('deriva una clave distinta del secreto (separación de dominio) y estable', () => {
    const secret = 'jwt-access-secret';
    const derived = deriveLoginFingerprintKey(secret);

    expect(derived).not.toBe(secret);
    expect(derived).not.toContain(secret);
    expect(derived).toMatch(/^[0-9a-f]{64}$/);
    expect(deriveLoginFingerprintKey(secret)).toBe(derived);
    expect(deriveLoginFingerprintKey('otro-secreto')).not.toBe(derived);
  });

  it('rechaza un secreto vacío', () => {
    expect(() => deriveLoginFingerprintKey('')).toThrow();
    expect(() => deriveLoginFingerprintKey('   ')).toThrow();
  });
});
