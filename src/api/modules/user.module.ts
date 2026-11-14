import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { LoginUseCase } from 'src/application/use-cases/auth/login.use-case';
import { RefreshTokenUseCase } from 'src/application/use-cases/auth/refresh-token.use-case';
import { RegisterAdminUseCase } from 'src/application/use-cases/auth/register-admin.use-case';
import { ChangePasswordUseCase } from 'src/application/use-cases/user/change-password.use-case';
import { TOKEN_SERVICE, TokenService } from 'src/domain/services/token.service';
import { PrismaUserRepository } from 'src/infrastructure/persistence/prisma/prisma-user.repository';
import { BcryptPasswordHasher } from 'src/infrastructure/services/bcrypt-password-hasher.service';
import { JwtTokenService } from 'src/infrastructure/services/jwt-token.service';
import { PrismaModule } from 'src/prisma/prisma.module';
import { UserController } from '../controllers/user.controller';
import { ChangeUserStatusUseCase } from 'src/application/use-cases/user/change-user-status.use-case';
import { LogoutUseCase } from 'src/application/use-cases/auth/logout.use-case';

@Module({
  imports: [
    PrismaModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow('JWT_ACCESS_SECRET'),
        signOptions: {
          expiresIn: config.get('JWT_ACCESS_EXPIRES_IN', '15m'),
        },
      }),
    }),
  ],
  providers: [
    BcryptPasswordHasher,
    {
      provide: TOKEN_SERVICE,
      useClass: JwtTokenService,
    },
    {
      provide: RegisterAdminUseCase,
      useFactory: (
        userRepository: PrismaUserRepository,
        passwordHasher: BcryptPasswordHasher,
      ) => new RegisterAdminUseCase(userRepository, passwordHasher),
      inject: [PrismaUserRepository, BcryptPasswordHasher],
    },
    {
      provide: LoginUseCase,
      useFactory: (
        userRepository: PrismaUserRepository,
        passwordHasher: BcryptPasswordHasher,
        tokenService: TokenService,
      ) => new LoginUseCase(userRepository, passwordHasher, tokenService),
      inject: [PrismaUserRepository, BcryptPasswordHasher, TOKEN_SERVICE],
    },
    {
      provide: LogoutUseCase,
      useFactory: (userRepository: PrismaUserRepository) =>
        new LogoutUseCase(userRepository),
      inject: [PrismaUserRepository],
    },
    {
      provide: RefreshTokenUseCase,
      useFactory: (
        userRepository: PrismaUserRepository,
        tokenService: TokenService,
      ) => new RefreshTokenUseCase(userRepository, tokenService),
      inject: [PrismaUserRepository, TOKEN_SERVICE],
    },
    {
      provide: ChangePasswordUseCase,
      useFactory: (
        userRepository: PrismaUserRepository,
        passwordHasher: BcryptPasswordHasher,
      ) => new ChangePasswordUseCase(userRepository, passwordHasher),
      inject: [PrismaUserRepository, BcryptPasswordHasher],
    },
    {
      provide: ChangeUserStatusUseCase,
      useFactory: (userRepository: PrismaUserRepository) =>
        new ChangeUserStatusUseCase(userRepository),
      inject: [PrismaUserRepository],
    },
  ],
  controllers: [UserController],
  exports: [TOKEN_SERVICE],
})
export class UserModule {}
