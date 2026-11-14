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
   * (`startSession`, `rotateRefreshToken`, `revokeAllSessions`,
   * `changePasswordAndRevokeSessions`).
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
   * Abre una sesión nueva (login) cerrando la anterior, en una sola sentencia
   * condicionada (compare-and-swap) a `expectedTokenVersion`:
   * `tokenVersion = tokenVersion + 1`, `hashedRefreshToken = newHash`,
   * `refreshTokenExpiresAt = newExpiresAt`. Política de UNA sola sesión activa:
   * los tokens de la sesión anterior quedan invalidados por la versión.
   * Exige además `isActive = true`: un usuario desactivado entre la lectura y
   * la escritura no puede quedar con una sesión viva.
   * Los tokens de la nueva sesión deben firmarse con `expectedTokenVersion + 1`.
   * @returns `true` si este llamante abrió la sesión; `false` si la versión
   * cambió entre la lectura y la escritura (login concurrente o revocación).
   */
  startSession(
    userId: string,
    expectedTokenVersion: number,
    newHash: string,
    newExpiresAt: Date,
  ): Promise<Result<boolean, RepositoryError>>;

  /**
   * Rotación atómica (compare-and-swap) del refresh token: reemplaza el hash y
   * la expiración solo si la fila sigue teniendo `expectedOldHash`,
   * `expectedTokenVersion`, una sesión no expirada e `isActive = true`.
   * @returns `true` si este llamante ganó la rotación; `false` si el token ya
   * fue rotado/revocado (reutilización o carrera entre dos refresh).
   */
  rotateRefreshToken(
    userId: string,
    expectedTokenVersion: number,
    expectedOldHash: string,
    newHash: string,
    newExpiresAt: Date,
  ): Promise<Result<boolean, RepositoryError>>;

  /**
   * Revoca todas las sesiones de forma atómica: incrementa `tokenVersion` en la
   * BD (sin leer-modificar-escribir) y borra hash y expiración del refresh.
   * Con `expectedTokenVersion` solo revoca si la versión sigue siendo esa: lo
   * usa la detección de reutilización para no cerrar una sesión nueva abierta
   * por un login posterior a la lectura del usuario.
   * @returns `true` si se actualizó la fila.
   */
  revokeAllSessions(
    userId: string,
    expectedTokenVersion?: number,
  ): Promise<Result<boolean, RepositoryError>>;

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
   * uno que llegue después pierde su compare-and-swap (`startSession` exige la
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
