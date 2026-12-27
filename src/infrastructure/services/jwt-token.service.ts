import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  TokenPayload,
  TokenService,
  TokenSubject,
  TokenType,
} from '../../domain/services/token.service';
import { UUID_PATTERN } from '../../shared/constants';

/** Algoritmo fijado para los refresh tokens (firma y verificación). */
const REFRESH_TOKEN_ALGORITHM = 'HS256';

@Injectable()
export class JwtTokenService implements TokenService {
  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  generateAccessToken(subject: TokenSubject): string {
    return this.jwtService.sign(
      { ...subject, typ: 'access' satisfies TokenType },
      {
        secret: this.configService.getOrThrow<string>('JWT_ACCESS_SECRET'),
        expiresIn: this.configService.get('JWT_ACCESS_EXPIRES_IN', '1d'),
      },
    );
  }

  generateRefreshToken(subject: TokenSubject): string {
    return this.jwtService.sign(
      {
        sub: subject.sub,
        name: subject.name,
        tokenVersion: subject.tokenVersion,
        sessionId: subject.sessionId,
        typ: 'refresh' satisfies TokenType,
        jti: randomUUID(),
      },
      {
        secret: this.configService.getOrThrow<string>('JWT_REFRESH_SECRET'),
        expiresIn: this.configService.get('JWT_REFRESH_EXPIRES_IN', '7d'),
        algorithm: REFRESH_TOKEN_ALGORITHM,
      },
    );
  }

  verify(token: string): TokenPayload {
    const payload = this.jwtService.verify<TokenPayload>(token, {
      secret: this.configService.getOrThrow<string>('JWT_ACCESS_SECRET'),
    });

    this.assertTokenType(payload, 'access');
    this.assertSessionId(payload);
    return payload;
  }

  verifyRefreshToken(token: string): TokenPayload {
    const payload = this.jwtService.verify<TokenPayload>(token, {
      secret: this.configService.getOrThrow<string>('JWT_REFRESH_SECRET'),
      algorithms: [REFRESH_TOKEN_ALGORITHM],
    });

    this.assertTokenType(payload, 'refresh');
    this.assertSessionId(payload);

    // Los refresh emitidos antes de la rotación no llevan jti ni tokenVersion
    // numérico: se rechazan y el usuario debe volver a iniciar sesión.
    if (
      typeof payload.jti !== 'string' ||
      payload.jti.length === 0 ||
      typeof payload.tokenVersion !== 'number'
    ) {
      throw new Error('Token de refresco sin identificador o versión');
    }

    return payload;
  }

  decode(token: string): TokenPayload | null {
    return this.jwtService.decode(token) as TokenPayload | null;
  }

  /**
   * Tokens issued before sessions were per device carry no `sessionId`: they
   * are rejected (401) and the user logs in again once.
   */
  private assertSessionId(payload: TokenPayload): void {
    if (
      typeof payload.sessionId !== 'string' ||
      !UUID_PATTERN.test(payload.sessionId)
    ) {
      throw new Error('Token sin identificador de sesión');
    }
  }

  private assertTokenType(payload: TokenPayload, expected: TokenType): void {
    if (!payload || payload.typ !== expected) {
      throw new Error('Tipo de token inválido');
    }
  }
}
