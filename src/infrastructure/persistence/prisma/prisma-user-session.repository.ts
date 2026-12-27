import { Injectable } from '@nestjs/common';
import {
  MAX_SESSIONS_PER_USER,
  UserSession,
} from 'src/domain/entities/user-session.entity';
import {
  RepositoryError,
  RepositoryErrorMeta,
  RepositoryOperation,
} from 'src/domain/errors/repository.error';
import { UserSessionRepository } from 'src/domain/repositories/user-session.repository';
import { UserSession as PrismaUserSession } from 'src/generated/prisma/client';
import { PrismaService } from 'src/prisma/prisma.service';
import { UUID_PATTERN } from 'src/shared/constants';
import { Result } from 'src/shared/result';
import { mapPrismaError } from './prisma-error.mapper';
import { UserSessionMapper } from './user-session.mapper';

const SESSION_ENTITY = 'UserSession';
// Same limits as UnitOfWork.
const TRANSACTION_OPTIONS = { maxWait: 5000, timeout: 10000 };

@Injectable()
export class PrismaUserSessionRepository implements UserSessionRepository {
  constructor(private readonly _prismaService: PrismaService) {}

  async open(session: UserSession): Promise<Result<boolean, RepositoryError>> {
    const { userId, tokenVersion, createdAt } = session;

    try {
      const isOpened = await this._prismaService.$transaction(
        async (client) => {
          // FOR NO KEY UPDATE conflicts with the UPDATEs that raise the
          // version and with other logins of the user, but not with inserts
          // that reference the user (sales, payments). After waiting for the
          // lock PostgreSQL checks the conditions again on the committed row:
          // another login leaves it unchanged, so both logins succeed.
          const lockedUsers = await client.$queryRaw<Array<{ id: string }>>`
            SELECT "id"
            FROM "users"
            WHERE "id" = ${userId}::uuid
              AND "token_version" = ${tokenVersion}
              AND "is_active" = true
            FOR NO KEY UPDATE`;

          if (lockedUsers.length !== 1) {
            return false;
          }

          await client.userSession.deleteMany({
            where: {
              userId,
              OR: [
                { expiresAt: { lte: createdAt } },
                { tokenVersion: { not: tokenVersion } },
              ],
            },
          });

          const surplusSessions = await client.userSession.findMany({
            where: { userId },
            orderBy: [
              { lastUsedAt: 'desc' },
              { createdAt: 'desc' },
              { id: 'desc' },
            ],
            skip: MAX_SESSIONS_PER_USER - 1,
            select: { id: true },
          });

          if (surplusSessions.length > 0) {
            await client.userSession.deleteMany({
              where: {
                userId,
                id: { in: surplusSessions.map(({ id }) => id) },
              },
            });
          }

          await client.userSession.create({
            data: UserSessionMapper.toPersistence(session),
          });

          return true;
        },
        TRANSACTION_OPTIONS,
      );

      return Result.ok<boolean, RepositoryError>(isOpened);
    } catch (error) {
      return this.failure(error, 'Error abriendo la sesión', 'create');
    }
  }

  async findByIdAndUserId(
    sessionId: string,
    userId: string,
  ): Promise<Result<UserSession | null, RepositoryError>> {
    const keyResult = this.validateKey(sessionId, userId, 'read');
    if (keyResult.isFailure()) {
      return Result.fail(keyResult.getError());
    }

    let record: PrismaUserSession | null;

    try {
      record = await this._prismaService.userSession.findFirst({
        where: keyResult.getValue(),
      });
    } catch (error) {
      return this.failure(error, 'Error obteniendo la sesión', 'read');
    }

    if (!record) {
      return Result.ok(null);
    }

    try {
      return Result.ok<UserSession, RepositoryError>(
        UserSessionMapper.toDomain(record),
      );
    } catch (error) {
      return Result.fail(
        RepositoryError.unknown(
          'Los datos almacenados de la sesión no son válidos',
          { cause: error, meta: { entity: SESSION_ENTITY, operation: 'read' } },
        ),
      );
    }
  }

  async rotate(
    renewed: UserSession,
    expectedOldHash: string,
  ): Promise<Result<boolean, RepositoryError>> {
    try {
      // One UPDATE. Of two refreshes with the same token, the second waits for
      // the row, sees the new hash and updates nothing. Raw SQL because the
      // user's state must be checked in the same statement. The columns are
      // TIMESTAMP without time zone: dates travel as UTC parameters, never NOW().
      const affectedRows = await this._prismaService.$executeRaw`
        UPDATE "user_sessions" AS "target"
        SET "refresh_token_hash" = ${renewed.refreshTokenHash},
            "expires_at" = ${renewed.expiresAt}::timestamp,
            "last_used_at" = ${renewed.lastUsedAt}::timestamp
        FROM "users" AS "owner"
        WHERE "target"."id" = ${renewed.id}::uuid
          AND "target"."user_id" = ${renewed.userId}::uuid
          AND "target"."refresh_token_hash" = ${expectedOldHash}
          AND "target"."expires_at" > ${renewed.lastUsedAt}::timestamp
          AND "target"."token_version" = ${renewed.tokenVersion}
          AND "owner"."id" = "target"."user_id"
          AND "owner"."token_version" = "target"."token_version"
          AND "owner"."is_active" = true`;

      return Result.ok<boolean, RepositoryError>(affectedRows === 1);
    } catch (error) {
      return this.failure(error, 'Error rotando la sesión', 'update');
    }
  }

  async close(
    sessionId: string,
    userId: string,
  ): Promise<Result<boolean, RepositoryError>> {
    const keyResult = this.validateKey(sessionId, userId, 'delete');
    if (keyResult.isFailure()) {
      return Result.fail(keyResult.getError());
    }

    try {
      const { count } = await this._prismaService.userSession.deleteMany({
        where: keyResult.getValue(),
      });

      return Result.ok<boolean, RepositoryError>(count === 1);
    } catch (error) {
      return this.failure(error, 'Error cerrando la sesión', 'delete');
    }
  }

  private validateKey(
    sessionId: string,
    userId: string,
    operation: RepositoryOperation,
  ): Result<{ id: string; userId: string }, RepositoryError> {
    for (const [field, value] of Object.entries({ id: sessionId, userId })) {
      if (typeof value !== 'string' || !UUID_PATTERN.test(value)) {
        return Result.fail(
          RepositoryError.validation(
            'El identificador de la sesión no es un UUID válido',
            { meta: { entity: SESSION_ENTITY, field, operation } },
          ),
        );
      }
    }

    return Result.ok({
      id: sessionId.toLowerCase(),
      userId: userId.toLowerCase(),
    });
  }

  private failure<T>(
    error: unknown,
    fallback: string,
    operation: RepositoryOperation,
  ): Result<T, RepositoryError> {
    const meta: RepositoryErrorMeta = { entity: SESSION_ENTITY, operation };

    return Result.fail<T, RepositoryError>(
      mapPrismaError(error, fallback, meta),
    );
  }
}
