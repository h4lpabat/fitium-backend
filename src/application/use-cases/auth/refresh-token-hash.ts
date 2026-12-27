import { createHash, timingSafeEqual } from 'node:crypto';

/**
 * Hash de un refresh token para guardarlo en `UserSession.refreshTokenHash`.
 *
 * Se usa SHA-256 (hex, 64 caracteres) y no bcrypt: el refresh es un JWT de alta
 * entropía (incluye un `jti` aleatorio), así que no necesita un hash lento, y
 * bcrypt solo considera los primeros 72 bytes, que en un JWT HS256 del mismo
 * usuario son idénticos (cabecera + inicio del payload). Con bcrypt cualquier
 * refresh del usuario "coincidiría" con el hash guardado.
 */
export function hashRefreshToken(refreshToken: string): string {
  return createHash('sha256').update(refreshToken, 'utf8').digest('hex');
}

/**
 * Compara en tiempo constante el hash de `refreshToken` con el hash guardado.
 * Hashes de longitud distinta (p. ej. hashes bcrypt heredados) no coinciden.
 */
export function refreshTokenMatchesHash(
  refreshToken: string,
  storedHash: string | null,
): boolean {
  if (typeof storedHash !== 'string' || storedHash.length === 0) {
    return false;
  }

  const presented = Buffer.from(hashRefreshToken(refreshToken), 'utf8');
  const stored = Buffer.from(storedHash, 'utf8');

  if (presented.length !== stored.length) {
    return false;
  }

  return timingSafeEqual(presented, stored);
}
