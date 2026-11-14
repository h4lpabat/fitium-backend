import { Injectable } from '@nestjs/common';
import { User as DomainUser } from 'src/domain/entities/user.entity';
import {
  RepositoryError,
  RepositoryErrorMeta,
  RepositoryOperation,
} from 'src/domain/errors/repository.error';
import { UserRepository } from 'src/domain/repositories/user.repository';
import { Prisma, User as PrismaUser } from 'src/generated/prisma/client';
import { PrismaService } from 'src/prisma/prisma.service';
import { Result } from 'src/shared/result';
import { mapPrismaError } from './prisma-error.mapper';
import { UUID_PATTERN } from 'src/shared/constants';

const USER_ENTITY = 'User';

@Injectable()
export class PrismaUserRepository implements UserRepository {
  constructor(private readonly _prismaService: PrismaService) {}

  withTransaction(tx: Prisma.TransactionClient): UserRepository {
    return new PrismaUserRepository(tx as unknown as PrismaService);
  }

  async create(user: DomainUser): Promise<Result<DomainUser, RepositoryError>> {
    let record: PrismaUser;

    try {
      record = await this._prismaService.user.create({
        data: {
          name: user.name,
          email: user.email,
          passwordHash: user.passwordHash,
          isActive: user.isActive,
          hashedRefreshToken: user.hashRefreshToken,
          refreshTokenExpiresAt: user.refreshTokenExpiresAt,
          tokenVersion: user.tokenVersion,
        },
      });
    } catch (error) {
      return this.failure(error, 'Error creando la venta', {
        entity: USER_ENTITY,
        operation: 'create',
      });
    }

    return this.toDomainResult(record, 'create');
  }

  async update(user: DomainUser): Promise<Result<DomainUser, RepositoryError>> {
    const idResult = this.validateId(user.id, 'update');
    if (idResult.isFailure()) {
      return Result.fail(idResult.getError());
    }

    let record: PrismaUser;

    try {
      record = await this._prismaService.user.update({
        where: { id: idResult.getValue() },
        // Sin campos de sesión (tokenVersion, hashedRefreshToken,
        // refreshTokenExpiresAt): reescribirlos con valores leídos antes
        // resucitaría tokens revocados o desharía una rotación concurrente.
        // Solo los escriben los métodos atómicos dedicados.
        data: {
          name: user.name,
          email: user.email,
          passwordHash: user.passwordHash,
        },
      });
    } catch (error) {
      return this.failure(error, 'Error actualizando el usuario', {
        entity: USER_ENTITY,
        field: 'id',
        operation: 'update',
      });
    }

    return this.toDomainResult(record, 'update');
  }

  async updateStatus(
    user: DomainUser,
  ): Promise<Result<DomainUser, RepositoryError>> {
    const idResult = this.validateId(user.id, 'update');
    if (idResult.isFailure()) {
      return Result.fail(idResult.getError());
    }

    let record: PrismaUser;

    try {
      record = await this._prismaService.user.update({
        where: { id: idResult.getValue() },
        data: {
          isActive: user.isActive,
        },
      });
    } catch (error) {
      return this.failure(error, 'Error cambiando el estado del usuario', {
        entity: USER_ENTITY,
        field: 'isActive',
        operation: 'update',
      });
    }

    return this.toDomainResult(record, 'update');
  }

  async findAll(): Promise<Result<DomainUser[], RepositoryError>> {
    let records: PrismaUser[];

    try {
      records = await this._prismaService.user.findMany({
        where: {
          isActive: true,
        },
      });
    } catch (error) {
      return this.failure(error, 'Error obteniendo los usuarios', {
        entity: USER_ENTITY,
        operation: 'read',
      });
    }

    const users: DomainUser[] = [];

    for (const record of records) {
      const mapped = this.toDomainResult(record, 'read');

      if (mapped.isFailure()) {
        return Result.fail(mapped.getError());
      }

      users.push(mapped.getValue());
    }

    return Result.ok(users);
  }

  async findById(
    userId: string,
  ): Promise<Result<DomainUser | null, RepositoryError>> {
    const idResult = this.validateId(userId, 'read');
    if (idResult.isFailure()) {
      return Result.fail(idResult.getError());
    }

    let record: PrismaUser | null;

    try {
      record = await this._prismaService.user.findUnique({
        where: {
          id: idResult.getValue(),
        },
      });
    } catch (error) {
      return this.failure(error, 'Error obteniendo el usuario', {
        entity: USER_ENTITY,
        field: 'id',
        operation: 'read',
      });
    }

    if (!record) {
      return Result.ok(null);
    }

    return this.toDomainResult(record, 'read');
  }

  async findByEmail(
    email: string,
  ): Promise<Result<DomainUser | null, RepositoryError>> {
    let record: PrismaUser | null;

    try {
      record = await this._prismaService.user.findUnique({
        where: {
          email,
        },
      });
    } catch (error) {
      return this.failure(error, 'Error obteniendo el usuario', {
        entity: USER_ENTITY,
        field: 'id',
        operation: 'read',
      });
    }

    if (!record) {
      return Result.ok(null);
    }

    return this.toDomainResult(record, 'read');
  }

  async startSession(
    userId: string,
    expectedTokenVersion: number,
    newHash: string,
    newExpiresAt: Date,
  ): Promise<Result<boolean, RepositoryError>> {
    const idResult = this.validateId(userId, 'update');
    if (idResult.isFailure()) {
      return Result.fail(idResult.getError());
    }

    try {
      // Compare-and-swap: un único UPDATE ... WHERE tokenVersion = leída. Si
      // dos logins concurrentes leyeron la misma versión, solo uno ve count 1.
      const { count } = await this._prismaService.user.updateMany({
        where: {
          id: idResult.getValue(),
          tokenVersion: expectedTokenVersion,
        },
        data: {
          tokenVersion: { increment: 1 },
          hashedRefreshToken: newHash,
          refreshTokenExpiresAt: newExpiresAt,
        },
      });

      return Result.ok<boolean, RepositoryError>(count === 1);
    } catch (error) {
      return this.failure(error, 'Error guardando la sesión del usuario', {
        entity: USER_ENTITY,
        field: 'hashedRefreshToken',
        operation: 'update',
      });
    }
  }

  async rotateRefreshToken(
    userId: string,
    expectedTokenVersion: number,
    expectedOldHash: string,
    newHash: string,
    newExpiresAt: Date,
  ): Promise<Result<boolean, RepositoryError>> {
    const idResult = this.validateId(userId, 'update');
    if (idResult.isFailure()) {
      return Result.fail(idResult.getError());
    }

    try {
      // Compare-and-swap: un único UPDATE ... WHERE hash = viejo. Si dos
      // refresh concurrentes presentan el mismo token, solo uno ve count === 1.
      const { count } = await this._prismaService.user.updateMany({
        where: {
          id: idResult.getValue(),
          tokenVersion: expectedTokenVersion,
          hashedRefreshToken: expectedOldHash,
          refreshTokenExpiresAt: { gt: new Date() },
        },
        data: {
          hashedRefreshToken: newHash,
          refreshTokenExpiresAt: newExpiresAt,
        },
      });

      return Result.ok<boolean, RepositoryError>(count === 1);
    } catch (error) {
      return this.failure(error, 'Error rotando la sesión del usuario', {
        entity: USER_ENTITY,
        field: 'hashedRefreshToken',
        operation: 'update',
      });
    }
  }

  async changePasswordAndRevokeSessions(
    userId: string,
    expectedCurrentPasswordHash: string,
    newPasswordHash: string,
  ): Promise<Result<boolean, RepositoryError>> {
    const idResult = this.validateId(userId, 'update');
    if (idResult.isFailure()) {
      return Result.fail(idResult.getError());
    }

    try {
      // Una sola sentencia: nueva contraseña + revocación de todas las
      // sesiones, condicionada al hash de contraseña verificado.
      const { count } = await this._prismaService.user.updateMany({
        where: {
          id: idResult.getValue(),
          passwordHash: expectedCurrentPasswordHash,
        },
        data: {
          passwordHash: newPasswordHash,
          tokenVersion: { increment: 1 },
          hashedRefreshToken: null,
          refreshTokenExpiresAt: null,
        },
      });

      return Result.ok<boolean, RepositoryError>(count === 1);
    } catch (error) {
      return this.failure(error, 'Error cambiando la contraseña del usuario', {
        entity: USER_ENTITY,
        field: 'passwordHash',
        operation: 'update',
      });
    }
  }

  async revokeAllSessions(
    userId: string,
    expectedTokenVersion?: number,
  ): Promise<Result<boolean, RepositoryError>> {
    const idResult = this.validateId(userId, 'update');
    if (idResult.isFailure()) {
      return Result.fail(idResult.getError());
    }

    try {
      const { count } = await this._prismaService.user.updateMany({
        where:
          expectedTokenVersion === undefined
            ? { id: idResult.getValue() }
            : { id: idResult.getValue(), tokenVersion: expectedTokenVersion },
        data: {
          tokenVersion: { increment: 1 },
          hashedRefreshToken: null,
          refreshTokenExpiresAt: null,
        },
      });

      return Result.ok<boolean, RepositoryError>(count === 1);
    } catch (error) {
      return this.failure(error, 'Error revocando las sesiones del usuario', {
        entity: USER_ENTITY,
        field: 'tokenVersion',
        operation: 'update',
      });
    }
  }

  private validateId(
    id: unknown,
    operation: RepositoryOperation,
  ): Result<string, RepositoryError> {
    if (typeof id !== 'string' || id.trim().length === 0) {
      return Result.fail<string, RepositoryError>(
        RepositoryError.validation('El ID del usuario es obligatorio', {
          meta: { entity: USER_ENTITY, field: 'id', operation },
        }),
      );
    }

    const normalized = id.trim().toLowerCase();

    if (!UUID_PATTERN.test(normalized)) {
      return Result.fail<string, RepositoryError>(
        RepositoryError.validation('El ID del usuario no es un UUID válido', {
          meta: { entity: USER_ENTITY, field: 'id', operation },
        }),
      );
    }

    return Result.ok<string, RepositoryError>(normalized);
  }

  private toDomainResult(
    record: PrismaUser,
    operation: RepositoryOperation,
  ): Result<DomainUser, RepositoryError> {
    try {
      return Result.ok<DomainUser, RepositoryError>(this.toDomain(record));
    } catch (error) {
      return Result.fail<DomainUser, RepositoryError>(
        RepositoryError.unknown(
          'Los datos almacenados del usuario no son válidos',
          {
            cause: error,
            meta: { entity: USER_ENTITY, operation },
          },
        ),
      );
    }
  }

  private failure<T>(
    error: unknown,
    fallback: string,
    meta: RepositoryErrorMeta,
  ): Result<T, RepositoryError> {
    return Result.fail<T, RepositoryError>(
      mapPrismaError(error, fallback, meta),
    );
  }

  private toDomain(user: PrismaUser): DomainUser {
    return DomainUser.fromPersistence({
      id: user.id,
      name: user.name,
      email: user.email,
      passwordHash: user.passwordHash,
      isActive: user.isActive,
      hashedRefreshToken: user.hashedRefreshToken,
      refreshTokenExpiresAt: user.refreshTokenExpiresAt,
      tokenVersion: user.tokenVersion,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    });
  }
}
