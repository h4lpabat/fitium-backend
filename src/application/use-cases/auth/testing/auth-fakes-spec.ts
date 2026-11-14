/**
 * Dobles de prueba para los specs de auth. El sufijo `-spec.ts` lo excluye del
 * build (tsconfig.build excluye los ficheros terminados en "spec.ts") sin que
 * jest lo ejecute como suite (testRegex exige ".spec.ts").
 */
import { User } from 'src/domain/entities/user.entity';
import { RepositoryError } from 'src/domain/errors/repository.error';
import { UserRepository } from 'src/domain/repositories/user.repository';
import {
  TokenPayload,
  TokenService,
  TokenSubject,
} from 'src/domain/services/token.service';
import { Result } from 'src/shared/result';

export const USER_ID = '7f1c2a54-3b9e-4c1d-8e2f-0a1b2c3d4e5f';

export interface UserRow {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  isActive: boolean;
  hashedRefreshToken: string | null;
  refreshTokenExpiresAt: Date | null;
  tokenVersion: number;
  createdAt: Date;
  updatedAt: Date;
}

export function makeRow(overrides: Partial<UserRow> = {}): UserRow {
  return {
    id: USER_ID,
    name: 'Ana Pérez',
    email: 'ana@example.com',
    passwordHash: '$2b$10$abcdefghijklmnopqrstuvabcdefghijklmnopqrstuvwxyz0123',
    isActive: true,
    hashedRefreshToken: null,
    refreshTokenExpiresAt: null,
    tokenVersion: 0,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  };
}

/**
 * Repositorio en memoria con la misma semántica condicional (CAS) que los
 * `updateMany` de PrismaUserRepository.
 */
export class InMemoryUserRepository implements UserRepository {
  public row: UserRow | null;
  public fullUpdateCalls = 0;
  /** Permite forzar que el CAS pierda (simula otra petición que ganó). */
  public forceCasLoss = false;

  constructor(row: UserRow | null) {
    this.row = row ? { ...row } : null;
  }

  private toDomain(): User | null {
    return this.row ? User.fromPersistence({ ...this.row }) : null;
  }

  async create(user: User): Promise<Result<User, RepositoryError>> {
    return Result.ok(user);
  }

  /** Misma semántica que PrismaUserRepository.update: sin campos de sesión. */
  async update(user: User): Promise<Result<User, RepositoryError>> {
    this.fullUpdateCalls++;
    if (this.row && this.row.id === user.id) {
      this.row.name = user.name;
      this.row.email = user.email;
      this.row.passwordHash = user.passwordHash;
    }
    return Result.ok(this.toDomain() ?? user);
  }

  async changePasswordAndRevokeSessions(
    userId: string,
    expectedCurrentPasswordHash: string,
    newPasswordHash: string,
  ): Promise<Result<boolean, RepositoryError>> {
    if (
      !this.row ||
      this.row.id !== userId ||
      this.row.passwordHash !== expectedCurrentPasswordHash
    ) {
      return Result.ok(false);
    }
    this.row.passwordHash = newPasswordHash;
    this.row.tokenVersion += 1;
    this.row.hashedRefreshToken = null;
    this.row.refreshTokenExpiresAt = null;
    return Result.ok(true);
  }

  async updateStatus(user: User): Promise<Result<User, RepositoryError>> {
    return Result.ok(user);
  }

  async findAll(): Promise<Result<User[], RepositoryError>> {
    const user = this.toDomain();
    return Result.ok(user ? [user] : []);
  }

  async findById(id: string): Promise<Result<User | null, RepositoryError>> {
    return Result.ok(this.row && this.row.id === id ? this.toDomain() : null);
  }

  async findByEmail(
    email: string,
  ): Promise<Result<User | null, RepositoryError>> {
    return Result.ok(
      this.row && this.row.email === email ? this.toDomain() : null,
    );
  }

  async startSession(
    userId: string,
    expectedTokenVersion: number,
    newHash: string,
    newExpiresAt: Date,
  ): Promise<Result<boolean, RepositoryError>> {
    if (
      !this.row ||
      this.row.id !== userId ||
      this.row.tokenVersion !== expectedTokenVersion
    ) {
      return Result.ok(false);
    }
    this.row.tokenVersion += 1;
    this.row.hashedRefreshToken = newHash;
    this.row.refreshTokenExpiresAt = newExpiresAt;
    return Result.ok(true);
  }

  async rotateRefreshToken(
    userId: string,
    expectedTokenVersion: number,
    expectedOldHash: string,
    newHash: string,
    newExpiresAt: Date,
  ): Promise<Result<boolean, RepositoryError>> {
    if (
      this.forceCasLoss ||
      !this.row ||
      this.row.id !== userId ||
      this.row.tokenVersion !== expectedTokenVersion ||
      this.row.hashedRefreshToken !== expectedOldHash ||
      !this.row.refreshTokenExpiresAt ||
      this.row.refreshTokenExpiresAt.getTime() <= Date.now()
    ) {
      return Result.ok(false);
    }
    this.row.hashedRefreshToken = newHash;
    this.row.refreshTokenExpiresAt = newExpiresAt;
    return Result.ok(true);
  }

  async revokeAllSessions(
    userId: string,
    expectedTokenVersion?: number,
  ): Promise<Result<boolean, RepositoryError>> {
    if (
      !this.row ||
      this.row.id !== userId ||
      (expectedTokenVersion !== undefined &&
        this.row.tokenVersion !== expectedTokenVersion)
    ) {
      return Result.ok(false);
    }
    this.row.tokenVersion += 1;
    this.row.hashedRefreshToken = null;
    this.row.refreshTokenExpiresAt = null;
    return Result.ok(true);
  }
}

/**
 * TokenService falso: cada refresh emitido es distinto (contador como jti) y
 * `decode` devuelve una `exp` configurable.
 */
export class FakeTokenService implements TokenService {
  private counter = 0;
  private readonly issued = new Map<string, TokenPayload>();
  public refreshTtlSeconds = 7 * 24 * 3600;

  generateAccessToken(subject: TokenSubject): string {
    this.counter++;
    const token = `access.${subject.sub}.${subject.tokenVersion}.${this.counter}`;
    this.issued.set(token, { ...subject, typ: 'access' });
    return token;
  }

  generateRefreshToken(subject: TokenSubject): string {
    this.counter++;
    const jti = `jti-${this.counter}`;
    const token = `refresh.${subject.sub}.${subject.tokenVersion}.${jti}`;
    const nowSec = Math.floor(Date.now() / 1000);
    this.issued.set(token, {
      ...subject,
      typ: 'refresh',
      jti,
      iat: nowSec,
      exp: nowSec + this.refreshTtlSeconds,
    });
    return token;
  }

  /** Registra un refresh "ajeno" (p. ej. con otra tokenVersion). */
  issueRefresh(subject: TokenSubject): string {
    return this.generateRefreshToken(subject);
  }

  verify(token: string): TokenPayload {
    const payload = this.issued.get(token);
    if (!payload || payload.typ !== 'access') throw new Error('invalid');
    return payload;
  }

  verifyRefreshToken(token: string): TokenPayload {
    const payload = this.issued.get(token);
    if (!payload || payload.typ !== 'refresh') throw new Error('invalid');
    return payload;
  }

  decode(token: string): TokenPayload | null {
    return this.issued.get(token) ?? null;
  }
}
