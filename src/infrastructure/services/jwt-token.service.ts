import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  TokenPayload,
  TokenService,
  TokenSubject,
  TokenType,
} from '../../domain/services/token.service';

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
      { ...subject, typ: 'refresh' satisfies TokenType },
      {
        secret: this.configService.getOrThrow<string>('JWT_REFRESH_SECRET'),
        expiresIn: this.configService.get('JWT_REFRESH_EXPIRES_IN', '7d'),
      },
    );
  }

  verify(token: string): TokenPayload {
    const payload = this.jwtService.verify<TokenPayload>(token, {
      secret: this.configService.getOrThrow<string>('JWT_ACCESS_SECRET'),
    });

    this.assertTokenType(payload, 'access');
    return payload;
  }

  verifyRefreshToken(token: string): TokenPayload {
    const payload = this.jwtService.verify<TokenPayload>(token, {
      secret: this.configService.getOrThrow<string>('JWT_REFRESH_SECRET'),
    });

    this.assertTokenType(payload, 'refresh');
    return payload;
  }

  decode(token: string): TokenPayload | null {
    return this.jwtService.decode(token) as TokenPayload | null;
  }

  private assertTokenType(payload: TokenPayload, expected: TokenType): void {
    if (!payload || payload.typ !== expected) {
      throw new Error('Tipo de token inválido');
    }
  }
}
