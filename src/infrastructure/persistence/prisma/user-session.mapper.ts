import { UserSession } from 'src/domain/entities/user-session.entity';
import { UserSession as PrismaUserSession } from 'src/generated/prisma/client';

export class UserSessionMapper {
  /** Throws (technical error) when the stored row is corrupt. */
  static toDomain(record: PrismaUserSession): UserSession {
    const dates = [record.expiresAt, record.createdAt, record.lastUsedAt];

    if (
      !record.id ||
      !record.userId ||
      !record.refreshTokenHash ||
      !Number.isInteger(record.tokenVersion) ||
      dates.some((date) => !(date instanceof Date))
    ) {
      throw new Error('Corrupt user_sessions row');
    }

    return UserSession.rehydrate({
      id: record.id,
      userId: record.userId,
      tokenVersion: record.tokenVersion,
      refreshTokenHash: record.refreshTokenHash,
      expiresAt: record.expiresAt,
      createdAt: record.createdAt,
      lastUsedAt: record.lastUsedAt,
    });
  }

  static toPersistence(session: UserSession): PrismaUserSession {
    return {
      id: session.id,
      userId: session.userId,
      tokenVersion: session.tokenVersion,
      refreshTokenHash: session.refreshTokenHash,
      expiresAt: session.expiresAt,
      createdAt: session.createdAt,
      lastUsedAt: session.lastUsedAt,
    };
  }
}
