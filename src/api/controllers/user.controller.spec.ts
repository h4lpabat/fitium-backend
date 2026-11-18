import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { NextFunction, Request, Response } from 'express';
import * as request from 'supertest';
import { AllExceptionsFilter } from 'src/api/interceptors/http-exception.filter';
import { LoginUseCase } from 'src/application/use-cases/auth/login.use-case';
import { LogoutUseCase } from 'src/application/use-cases/auth/logout.use-case';
import { RefreshTokenUseCase } from 'src/application/use-cases/auth/refresh-token.use-case';
import { RegisterAdminUseCase } from 'src/application/use-cases/auth/register-admin.use-case';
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

describe('UserController (HTTP)', () => {
  let app: INestApplication;
  const changeStatus = { execute: jest.fn() };
  const logout = { execute: jest.fn() };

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
      ],
    }).compile();

    app = moduleRef.createNestApplication({ logger: false });
    // Simula lo que deja JwtAuthGuard en la petición (habilita @CurrentUser).
    app.use((req: Request, _res: Response, next: NextFunction) => {
      (req as Request & { user: TokenPayload }).user = {
        sub: ACTOR_ID,
        name: 'Admin',
        tokenVersion: 6,
        typ: 'access',
      };
      next();
    });
    app.useGlobalFilters(new AllExceptionsFilter(new FakeAppLogger()));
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
    it('pasa el sub y la tokenVersion del access token al caso de uso', async () => {
      const response = await request(app.getHttpServer()).post('/auth/logout');

      expect(response.status).toBe(201);
      expect(logout.execute).toHaveBeenCalledWith(ACTOR_ID, 6);
    });
  });
});
