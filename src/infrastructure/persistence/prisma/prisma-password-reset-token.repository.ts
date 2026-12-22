import { Injectable } from '@nestjs/common';
import {
  RepositoryError,
  RepositoryErrorMeta,
  RepositoryOperation,
} from 'src/domain/errors/repository.error';
import {
  ConsumeResetTokenOutcome,
  PasswordResetTokenRepository,
} from 'src/domain/repositories/password-reset-token.repository';
import { PrismaService } from 'src/prisma/prisma.service';
import { UUID_PATTERN } from 'src/shared/constants';
import { Result } from 'src/shared/result';
import { isTransactionApiError, mapPrismaError } from './prisma-error.mapper';

const TOKEN_ENTITY = 'PasswordResetToken';
// Same limits as UnitOfWork.
const TRANSACTION_OPTIONS = { maxWait: 5000, timeout: 10000 };

/** Thrown inside the transaction to roll back the consumption of the token. */
class UnusableResetToken extends Error {}

@Injectable()
export class PrismaPasswordResetTokenRepository implements PasswordResetTokenRepository {
  constructor(private readonly _prismaService: PrismaService) {}

  async issue(
    userId: string,
    tokenHash: string,
    expiresAt: Date,
    now: Date,
  ): Promise<Result<void, RepositoryError>> {
    const idResult = this.validateId(userId, 'create');
    if (idResult.isFailure()) {
      return Result.fail(idResult.getError());
    }
    const id = idResult.getValue();

    try {
      await this._prismaService.$transaction(async (client) => {
        await client.passwordResetToken.updateMany({
          where: { userId: id, usedAt: null },
          data: { usedAt: now },
        });
        // `createdAt` comes from the same clock the resend cooldown reads.
        await client.passwordResetToken.create({
          data: { userId: id, tokenHash, expiresAt, createdAt: now },
        });
      }, TRANSACTION_OPTIONS);
    } catch (error) {
      return this.failure(error, 'Error guardando el enlace de recuperación', {
        entity: TOKEN_ENTITY,
        operation: 'create',
      });
    }

    return Result.ok(undefined);
  }

  async findLatestIssuedAt(
    userId: string,
  ): Promise<Result<Date | null, RepositoryError>> {
    const idResult = this.validateId(userId, 'read');
    if (idResult.isFailure()) {
      return Result.fail(idResult.getError());
    }

    try {
      const latest = await this._prismaService.passwordResetToken.findFirst({
        where: { userId: idResult.getValue() },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true },
      });

      return Result.ok<Date | null, RepositoryError>(latest?.createdAt ?? null);
    } catch (error) {
      return this.failure(
        error,
        'Error consultando el enlace de recuperación',
        {
          entity: TOKEN_ENTITY,
          operation: 'read',
        },
      );
    }
  }

  async consumeAndSetPassword(
    tokenHash: string,
    newPasswordHash: string,
    now: Date,
  ): Promise<Result<ConsumeResetTokenOutcome, RepositoryError>> {
    try {
      await this._prismaService.$transaction(async (client) => {
        // Conditional UPDATE: of two concurrent uses of the same link, only
        // one sees count 1.
        const consumed = await client.passwordResetToken.updateMany({
          where: { tokenHash, usedAt: null, expiresAt: { gt: now } },
          data: { usedAt: now },
        });
        if (consumed.count !== 1) {
          throw new UnusableResetToken();
        }

        const token = await client.passwordResetToken.findUnique({
          where: { tokenHash },
          select: { userId: true },
        });
        if (!token) {
          throw new UnusableResetToken();
        }

        const updated = await client.user.updateMany({
          where: { id: token.userId, isActive: true },
          data: {
            passwordHash: newPasswordHash,
            tokenVersion: { increment: 1 },
            hashedRefreshToken: null,
            refreshTokenExpiresAt: null,
          },
        });
        if (updated.count !== 1) {
          throw new UnusableResetToken();
        }

        // No other link of this user survives a successful reset.
        await client.passwordResetToken.updateMany({
          where: { userId: token.userId, usedAt: null },
          data: { usedAt: now },
        });
      }, TRANSACTION_OPTIONS);
    } catch (error) {
      if (error instanceof UnusableResetToken) {
        return Result.ok<ConsumeResetTokenOutcome, RepositoryError>('INVALID');
      }

      return this.failure(error, 'Error restableciendo la contraseña', {
        entity: TOKEN_ENTITY,
        operation: 'update',
      });
    }

    return Result.ok<ConsumeResetTokenOutcome, RepositoryError>('RESET');
  }

  private validateId(
    userId: string,
    operation: RepositoryOperation,
  ): Result<string, RepositoryError> {
    const normalized = userId.trim().toLowerCase();

    if (!UUID_PATTERN.test(normalized)) {
      return Result.fail<string, RepositoryError>(
        RepositoryError.validation('El ID del usuario no es un UUID válido', {
          meta: { entity: TOKEN_ENTITY, field: 'userId', operation },
        }),
      );
    }

    return Result.ok<string, RepositoryError>(normalized);
  }

  private failure<T>(
    error: unknown,
    fallback: string,
    meta: RepositoryErrorMeta,
  ): Result<T, RepositoryError> {
    if (isTransactionApiError(error)) {
      return Result.fail<T, RepositoryError>(
        RepositoryError.unavailable(
          'Conflicto o interrupción de transacción; reintente la operación',
          { cause: error, meta },
        ),
      );
    }

    return Result.fail<T, RepositoryError>(
      mapPrismaError(error, fallback, meta),
    );
  }
}
