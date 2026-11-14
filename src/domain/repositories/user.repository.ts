import { Result } from 'src/shared/result';
import { RepositoryError } from '../errors/repository.error';
import { User } from '../entities/user.entity';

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
   * `expectedTokenVersion` y una sesión no expirada.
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
}
