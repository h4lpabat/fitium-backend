/**
 * Dobles de prueba para los specs de auth. El sufijo `-spec.ts` lo excluye del
 * build (tsconfig.build excluye los ficheros terminados en "spec.ts") sin que
 * jest lo ejecute como suite (testRegex exige ".spec.ts").
 */
import { User } from 'src/domain/entities/user.entity';
import { RepositoryError } from 'src/domain/errors/repository.error';
import {
  DeactivateUserOutcome,
  UserRepository,
} from 'src/domain/repositories/user.repository';
import {
  TokenPayload,
  TokenService,
  TokenSubject,
} from 'src/domain/services/token.service';
import { Result } from 'src/shared/result';

export const USER_ID = '7f1c2a54-3b9e-4c1d-8e2f-0a1b2c3d4e5f';
export const OTHER_USER_ID = '1a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d';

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
 *
 * `row` es el usuario principal (el de las pruebas de sesión); `others` son
 * usuarios adicionales (otros administradores) que solo intervienen en
 * `findById`, `findAll` y la activación/desactivación.
 */
export class InMemoryUserRepository implements UserRepository {
  public row: UserRow | null;
  public others: UserRow[];
  public fullUpdateCalls = 0;
  public updateStatusCalls = 0;
  /** Permite forzar que el CAS pierda (simula otra petición que ganó). */
  public forceCasLoss = false;
  /**
   * Se ejecuta en `startSession` justo antes del compare-and-swap: simula una
   * petición concurrente que confirma entre la lectura del login y su escritura.
   */
  public beforeStartSession?: () => Promise<void> | void;

  constructor(row: UserRow | null, others: UserRow[] = []) {
    this.row = row ? { ...row } : null;
    this.others = others.map((other) => ({ ...other }));
  }

  private toDomain(): User | null {
    return this.row ? User.fromPersistence({ ...this.row }) : null;
  }

  private allRows(): UserRow[] {
    return this.row ? [this.row, ...this.others] : [...this.others];
  }

  private rowById(id: string): UserRow | null {
    const normalized = id.trim().toLowerCase();
    return this.allRows().find((r) => r.id === normalized) ?? null;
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
    this.updateStatusCalls++;
    return Result.ok(user);
  }

  async findAll(): Promise<Result<User[], RepositoryError>> {
    return Result.ok(
      this.allRows()
        .filter((r) => r.isActive)
        .map((r) => User.fromPersistence({ ...r })),
    );
  }

  /** Normaliza el id como PrismaUserRepository.validateId (minúsculas). */
  async findById(id: string): Promise<Result<User | null, RepositoryError>> {
    const found = this.rowById(id);
    return Result.ok(found ? User.fromPersistence({ ...found }) : null);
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
    await this.beforeStartSession?.();
    if (
      !this.row ||
      this.row.id !== userId ||
      this.row.tokenVersion !== expectedTokenVersion ||
      !this.row.isActive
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
      !this.row.isActive ||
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

  /** Misma lógica de decisión que PrismaUserRepository (tras el bloqueo). */
  async deactivateAndRevokeSessions(
    targetUserId: string,
    actorUserId: string,
  ): Promise<Result<DeactivateUserOutcome, RepositoryError>> {
    const targetId = targetUserId.trim().toLowerCase();
    const actorId = actorUserId.trim().toLowerCase();

    if (targetId === actorId) {
      return Result.ok<DeactivateUserOutcome, RepositoryError>('SELF');
    }

    const activeIds = new Set(
      this.allRows()
        .filter((r) => r.isActive)
        .map((r) => r.id),
    );

    if (!activeIds.has(targetId)) {
      return Result.ok<DeactivateUserOutcome, RepositoryError>(
        'ALREADY_INACTIVE',
      );
    }
    if (activeIds.size < 2) {
      return Result.ok<DeactivateUserOutcome, RepositoryError>(
        'LAST_ACTIVE_USER',
      );
    }
    if (!activeIds.has(actorId)) {
      return Result.ok<DeactivateUserOutcome, RepositoryError>(
        'ACTOR_INACTIVE',
      );
    }

    const target = this.rowById(targetId) as UserRow;
    target.isActive = false;
    target.tokenVersion += 1;
    target.hashedRefreshToken = null;
    target.refreshTokenExpiresAt = null;
    return Result.ok<DeactivateUserOutcome, RepositoryError>('DEACTIVATED');
  }

  async activateAndRevokeSessions(
    userId: string,
  ): Promise<Result<boolean, RepositoryError>> {
    const target = this.rowById(userId);
    if (!target || target.isActive) {
      return Result.ok(false);
    }
    target.isActive = true;
    target.tokenVersion += 1;
    target.hashedRefreshToken = null;
    target.refreshTokenExpiresAt = null;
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
