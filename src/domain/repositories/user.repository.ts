import { Result } from 'src/shared/result';
import { RepositoryError } from '../errors/repository.error';
import { User } from '../entities/user.entity';

/**
 * Resultado de `deactivateAndRevokeSessions`:
 * - `DEACTIVATED`: el usuario quedó inactivo y sin sesiones.
 * - `SELF`: el actor intentó desactivarse a sí mismo.
 * - `ACTOR_INACTIVE`: el actor ya no está activo (p. ej. otro administrador lo
 *   desactivó en paralelo).
 * - `ALREADY_INACTIVE`: el objetivo no existe o ya estaba inactivo.
 * - `LAST_ACTIVE_USER`: desactivarlo dejaría el sistema sin usuarios activos.
 */
export type DeactivateUserOutcome =
  | 'DEACTIVATED'
  | 'SELF'
  | 'ACTOR_INACTIVE'
  | 'ALREADY_INACTIVE'
  | 'LAST_ACTIVE_USER';

export interface UserRepository {
  create(user: User): Promise<Result<User, RepositoryError>>;
  /**
   * Actualiza los datos de perfil (`name`, `email`, `passwordHash`). NO escribe
   * los campos de sesión (`tokenVersion`, `hashedRefreshToken`,
   * `refreshTokenExpiresAt`): esos solo los modifican los métodos atómicos
   * (`changePasswordAndRevokeSessions`, `deactivateAndRevokeSessions`,
   * `activateAndRevokeSessions`). Las sesiones de cada dispositivo están en
   * `UserSessionRepository`.
   */
  update(user: User): Promise<Result<User, RepositoryError>>;
  /**
   * @deprecated Solo escribe `isActive` y NO revoca sesiones: desactivar con
   * este método deja vivos access/refresh y reviven al reactivar. Usar
   * `deactivateAndRevokeSessions` / `activateAndRevokeSessions`.
   */
  updateStatus(user: User): Promise<Result<User, RepositoryError>>;
  findAll(): Promise<Result<User[], RepositoryError>>;
  findById(userId: string): Promise<Result<User | null, RepositoryError>>;
  findByEmail(email: string): Promise<Result<User | null, RepositoryError>>;

  /**
   * Cambia la contraseña y revoca todas las sesiones en una sola sentencia:
   * `passwordHash = newPasswordHash`, `tokenVersion = tokenVersion + 1`,
   * `hashedRefreshToken = null`, `refreshTokenExpiresAt = null`. Condicionada a
   * que el hash actual siga siendo `expectedCurrentPasswordHash` (el que se
   * verificó), para que dos cambios concurrentes no se pisen.
   * @returns `true` si se actualizó la fila; `false` si la contraseña cambió
   * entre la lectura y la escritura (o el usuario ya no existe).
   */
  changePasswordAndRevokeSessions(
    userId: string,
    expectedCurrentPasswordHash: string,
    newPasswordHash: string,
  ): Promise<Result<boolean, RepositoryError>>;

  /**
   * Desactiva `targetUserId` y revoca todas sus sesiones en una sola sentencia
   * (`isActive = false`, `tokenVersion + 1`, hash y expiración del refresh a
   * null), condicionada a `isActive = true`.
   *
   * Antes de escribir serializa contra otras desactivaciones bloqueando las
   * filas de los usuarios activos, y exige (sobre ese estado bloqueado), en este
   * orden: actor distinto del objetivo, objetivo activo, al menos otro usuario
   * activo y actor todavía activo. Así dos administradores que se desactivan mutuamente a la
   * vez no pueden dejar el sistema sin usuarios activos.
   *
   * Un login concurrente que confirme antes queda invalidado (la versión sube);
   * uno que llegue después no abre sesión (`UserSessionRepository.open` exige la
   * versión leída e `isActive = true`).
   */
  deactivateAndRevokeSessions(
    targetUserId: string,
    actorUserId: string,
  ): Promise<Result<DeactivateUserOutcome, RepositoryError>>;

  /**
   * Reactiva el usuario en una sola sentencia condicionada a `isActive = false`
   * SIN restaurar sesiones: incrementa `tokenVersion` y deja hash y expiración a
   * null, de modo que ningún token anterior a la reactivación (incluidos los de
   * usuarios desactivados con el antiguo `updateStatus`, que no revocaba) vuelve
   * a valer. El usuario debe iniciar sesión de nuevo.
   * @returns `true` si se reactivó; `false` si no existe o ya estaba activo.
   */
  activateAndRevokeSessions(
    userId: string,
  ): Promise<Result<boolean, RepositoryError>>;
}
