// @nestjs/jwt y @nestjs/config 12 se distribuyen como ESM y la config de jest
// actual no los transforma; se sustituyen por dobles. El de JwtService registra
// las opciones de firma y verificación, que es lo que este spec comprueba.
jest.mock('@nestjs/jwt', () => ({ JwtService: class {} }));
jest.mock('@nestjs/config', () => ({ ConfigService: class {} }));

import type { ConfigService } from '@nestjs/config';
import type { JwtService } from '@nestjs/jwt';
import { JwtTokenService } from './jwt-token.service';

const CONFIG: Record<string, string> = {
  JWT_ACCESS_SECRET: 'access-secret',
  JWT_REFRESH_SECRET: 'refresh-secret',
  JWT_ACCESS_EXPIRES_IN: '15m',
  JWT_REFRESH_EXPIRES_IN: '7d',
};

const config = {
  get: (key: string, fallback?: unknown) => CONFIG[key] ?? fallback,
  getOrThrow: (key: string) => {
    if (!(key in CONFIG)) throw new Error(`missing ${key}`);
    return CONFIG[key];
  },
} as unknown as ConfigService;

const subject = {
  sub: '7f1c2a54-3b9e-4c1d-8e2f-0a1b2c3d4e5f',
  name: 'Ana',
  tokenVersion: 2,
};

function makeJwtDouble() {
  const signed: { payload: Record<string, unknown>; options: any }[] = [];
  let verifyResult: Record<string, unknown> = {};
  const verifyCalls: any[] = [];

  const jwt = {
    sign: (payload: Record<string, unknown>, options: any) => {
      signed.push({ payload, options });
      return `token-${signed.length}`;
    },
    verify: (_token: string, options: any) => {
      verifyCalls.push(options);
      return verifyResult;
    },
    decode: () => null,
  } as unknown as JwtService;

  return {
    jwt,
    signed,
    verifyCalls,
    setVerifyResult: (value: Record<string, unknown>) => {
      verifyResult = value;
    },
  };
}

describe('JwtTokenService (refresh)', () => {
  it('firma el refresh con HS256, jti aleatorio distinto por token y tokenVersion', () => {
    const double = makeJwtDouble();
    const service = new JwtTokenService(double.jwt, config);

    service.generateRefreshToken(subject);
    service.generateRefreshToken(subject);

    const [a, b] = double.signed;
    expect(a.options.algorithm).toBe('HS256');
    expect(a.options.secret).toBe('refresh-secret');
    expect(a.options.jwtid).toBeUndefined(); // jti solo en el payload
    expect(a.payload.typ).toBe('refresh');
    expect(a.payload.tokenVersion).toBe(2);
    expect(a.payload.jti).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(a.payload.jti).not.toBe(b.payload.jti);
  });

  it('verifica el refresh fijando algorithms: [HS256] y el secreto de refresh', () => {
    const double = makeJwtDouble();
    const service = new JwtTokenService(double.jwt, config);
    double.setVerifyResult({ ...subject, typ: 'refresh', jti: 'abc' });

    const payload = service.verifyRefreshToken('t');

    expect(payload.jti).toBe('abc');
    expect(double.verifyCalls[0].algorithms).toEqual(['HS256']);
    expect(double.verifyCalls[0].secret).toBe('refresh-secret');
  });

  it('rechaza un refresh sin jti (emitido antes de la rotación)', () => {
    const double = makeJwtDouble();
    const service = new JwtTokenService(double.jwt, config);
    double.setVerifyResult({ ...subject, typ: 'refresh' });

    expect(() => service.verifyRefreshToken('t')).toThrow();
  });

  it('rechaza un access token presentado como refresh', () => {
    const double = makeJwtDouble();
    const service = new JwtTokenService(double.jwt, config);
    double.setVerifyResult({ ...subject, typ: 'access', jti: 'abc' });

    expect(() => service.verifyRefreshToken('t')).toThrow();
  });
});
