import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { NextFunction, Request, Response } from 'express';
import * as request from 'supertest';
import { IS_PUBLIC_KEY } from 'src/api/decorators/public.decorator';
import { AllExceptionsFilter } from 'src/api/interceptors/http-exception.filter';
import { ResponseInterceptor } from 'src/api/interceptors/response.interceptor';
import { LoginUseCase } from 'src/application/use-cases/auth/login.use-case';
import { LogoutUseCase } from 'src/application/use-cases/auth/logout.use-case';
import { RefreshTokenUseCase } from 'src/application/use-cases/auth/refresh-token.use-case';
import { RegisterAdminUseCase } from 'src/application/use-cases/auth/register-admin.use-case';
import { RequestPasswordResetUseCase } from 'src/application/use-cases/auth/request-password-reset.use-case';
import { ResetPasswordUseCase } from 'src/application/use-cases/auth/reset-password.use-case';
import { FakeAppLogger } from 'src/application/shared/testing/fake-app-logger';
import { ChangePasswordUseCase } from 'src/application/use-cases/user/change-password.use-case';
import { ChangeUserStatusUseCase } from 'src/application/use-cases/user/change-user-status.use-case';
import { TokenPayload } from 'src/domain/services/token.service';
import { Result } from 'src/shared/result';
import { UserController } from './user.controller';

// Prueba HTTP real (supertest) para que los pipes ligados a la ruta se apliquen:
// llamar al método del controlador directamente no ejecuta la validación.

const ACTOR_ID = '1a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d';
const TARGET_ID = '7f1c2a54-3b9e-4c1d-8e2f-0a1b2c3d4e5f';
const SESSION_ID = '5b0e7c1d-2f3a-4b5c-9d6e-7f8091a2b3c4';

describe('UserController (HTTP)', () => {
  let app: INestApplication;
  const changeStatus = { execute: jest.fn() };
  const logout = { execute: jest.fn() };
  const requestPasswordReset = { execute: jest.fn() };
  const resetPassword = { execute: jest.fn() };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [UserController],
      providers: [
        { provide: RegisterAdminUseCase, useValue: {} },
        { provide: LoginUseCase, useValue: {} },
        { provide: LogoutUseCase, useValue: logout },
        { provide: RefreshTokenUseCase, useValue: {} },
        { provide: ChangePasswordUseCase, useValue: {} },
        { provide: ChangeUserStatusUseCase, useValue: changeStatus },
        {
          provide: RequestPasswordResetUseCase,
          useValue: requestPasswordReset,
        },
        { provide: ResetPasswordUseCase, useValue: resetPassword },
      ],
    }).compile();

    app = moduleRef.createNestApplication({ logger: false });
    // Simula lo que deja JwtAuthGuard en la petición (habilita @CurrentUser).
    app.use((req: Request, _res: Response, next: NextFunction) => {
      (req as Request & { user: TokenPayload }).user = {
        sub: ACTOR_ID,
        name: 'Admin',
        tokenVersion: 6,
        sessionId: SESSION_ID,
        typ: 'access',
      };
      next();
    });
    app.useGlobalFilters(new AllExceptionsFilter(new FakeAppLogger()));
    app.useGlobalInterceptors(new ResponseInterceptor());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    changeStatus.execute.mockReset();
    changeStatus.execute.mockResolvedValue(Result.ok(undefined));
    logout.execute.mockReset();
    logout.execute.mockResolvedValue(Result.ok(undefined));
    requestPasswordReset.execute.mockReset();
    requestPasswordReset.execute.mockResolvedValue(
      Result.ok({ message: 'neutral message' }),
    );
    resetPassword.execute.mockReset();
    resetPassword.execute.mockResolvedValue(Result.ok(undefined));
  });

  describe('PATCH /auth/change-status/:id', () => {
    it.each([
      ['sin body', undefined],
      ['body vacío', {}],
      ['isActive como string', { isActive: 'true' }],
      ['isActive numérico', { isActive: 1 }],
      ['isActive null', { isActive: null }],
    ])('%s → 400 sin llamar al caso de uso', async (_label, body) => {
      const req = request(app.getHttpServer()).patch(
        `/auth/change-status/${TARGET_ID}`,
      );
      const response = await (body === undefined ? req : req.send(body));

      expect(response.status).toBe(400);
      expect(changeStatus.execute).not.toHaveBeenCalled();
    });

    it('id que no es UUID → 400 sin llamar al caso de uso', async () => {
      const response = await request(app.getHttpServer())
        .patch('/auth/change-status/no-es-un-uuid')
        .send({ isActive: false });

      expect(response.status).toBe(400);
      expect(changeStatus.execute).not.toHaveBeenCalled();
    });

    it.each([true, false])(
      'isActive=%s válido → 200 y pasa objetivo, actor (sub) y estado',
      async (isActive) => {
        const response = await request(app.getHttpServer())
          .patch(`/auth/change-status/${TARGET_ID}`)
          .send({ isActive });

        expect(response.status).toBe(200);
        expect(changeStatus.execute).toHaveBeenCalledWith({
          targetUserId: TARGET_ID,
          actorUserId: ACTOR_ID,
          isActive,
        });
      },
    );
  });

  describe('POST /auth/logout', () => {
    it('passes the user and the session of the access token to the use case', async () => {
      const response = await request(app.getHttpServer()).post('/auth/logout');

      expect(response.status).toBe(201);
      expect(logout.execute).toHaveBeenCalledWith(ACTOR_ID, SESSION_ID);
    });
  });

  describe.each(['forgotPassword', 'resetPassword'])('%s route', (handler) => {
    it('is public', () => {
      const method = Reflect.get(UserController.prototype, handler) as object;

      expect(Reflect.getMetadata(IS_PUBLIC_KEY, method)).toBe(true);
    });
  });

  describe('POST /auth/forgot-password', () => {
    it('answers 200 with the message of the use case and passes only the email', async () => {
      const response = await request(app.getHttpServer())
        .post('/auth/forgot-password')
        .send({ email: '  admin@fitium.test ', extra: 'ignored' });

      expect(response.status).toBe(200);
      expect(response.body.data).toEqual({ message: 'neutral message' });
      expect(requestPasswordReset.execute).toHaveBeenCalledWith({
        email: 'admin@fitium.test',
      });
    });

    it.each([
      ['no body', undefined],
      ['empty body', {}],
      ['non-string email', { email: 5 }],
      ['malformed email', { email: 'not-an-email' }],
      ['oversized email', { email: `${'a'.repeat(300)}@fitium.test` }],
    ])('%s -> 400 without calling the use case', async (_label, body) => {
      const req = request(app.getHttpServer()).post('/auth/forgot-password');
      const response = await (body === undefined ? req : req.send(body));

      expect(response.status).toBe(400);
      expect(requestPasswordReset.execute).not.toHaveBeenCalled();
    });
  });

  describe('POST /auth/reset-password', () => {
    const token = 'a'.repeat(43);
    const newPassword = 'Str0ng#Pass';

    it('answers 200 without data and passes token and newPassword', async () => {
      const response = await request(app.getHttpServer())
        .post('/auth/reset-password')
        .send({ token, newPassword });

      expect(response.status).toBe(200);
      expect(response.body.data).toBeNull();
      expect(resetPassword.execute).toHaveBeenCalledWith({
        token,
        newPassword,
      });
    });

    it.each([
      ['no body', undefined],
      ['missing token', { newPassword }],
      ['empty token', { token: '', newPassword }],
      ['non-string token', { token: 5, newPassword }],
      ['token over 200 characters', { token: 'a'.repeat(201), newPassword }],
      ['missing password', { token }],
      ['weak password', { token, newPassword: 'password' }],
      [
        'password over 128 characters',
        { token, newPassword: `Aa1#${'a'.repeat(125)}` },
      ],
    ])('%s -> 400 without calling the use case', async (_label, body) => {
      const req = request(app.getHttpServer()).post('/auth/reset-password');
      const response = await (body === undefined ? req : req.send(body));

      expect(response.status).toBe(400);
      expect(resetPassword.execute).not.toHaveBeenCalled();
    });
  });
});
