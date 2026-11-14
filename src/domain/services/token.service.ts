export interface TokenSubject {
  sub: string;
  name: string;
  tokenVersion: number;
}

export type TokenType = 'access' | 'refresh';

export interface TokenPayload extends TokenSubject {
  typ: TokenType;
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
