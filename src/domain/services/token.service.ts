export interface TokenSubject {
  sub: string;
  name: string;
  tokenVersion: number;
  /** `UserSession` (device) the token belongs to. */
  sessionId: string;
}

export type TokenType = 'access' | 'refresh';

export interface TokenPayload extends TokenSubject {
  typ: TokenType;
  /**
   * Identificador único del token. Obligatorio en los refresh tokens: garantiza
   * que dos refresh emitidos para el mismo usuario nunca sean idénticos (y por
   * tanto tampoco su hash).
   */
  jti?: string;
  iat?: number;
  exp?: number;
}

export const TOKEN_SERVICE = Symbol('TOKEN_SERVICE');

export interface TokenService {
  generateAccessToken(subject: TokenSubject): string;
  generateRefreshToken(subject: TokenSubject): string;
  verify(token: string): TokenPayload;
  verifyRefreshToken(token: string): TokenPayload;
  decode(token: string): TokenPayload | null;
}
