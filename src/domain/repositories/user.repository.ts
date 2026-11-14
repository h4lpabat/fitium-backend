import { Result } from 'src/shared/result';
import { RepositoryError } from '../errors/repository.error';
import { User } from '../entities/user.entity';

export interface UserRepository {
  create(user: User): Promise<Result<User, RepositoryError>>;
  update(user: User): Promise<Result<User, RepositoryError>>;
  updateStatus(user: User): Promise<Result<User, RepositoryError>>;
  findAll(): Promise<Result<User[], RepositoryError>>;
  findById(userId: string): Promise<Result<User | null, RepositoryError>>;
  findByEmail(email: string): Promise<Result<User | null, RepositoryError>>;

  /**
   * Guarda el hash del refresh token de una sesión nueva (login) solo si
   * `tokenVersion` sigue siendo `expectedTokenVersion`. Escritura parcial: no
   * reescribe el resto de columnas, así un login concurrente con una revocación
   * no devuelve `tokenVersion` a un valor anterior.
   * @returns `true` si se actualizó la fila; `false` si la versión cambió.
   */
  storeRefreshToken(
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
   * @returns `true` si existía el usuario.
   */
  revokeAllSessions(userId: string): Promise<Result<boolean, RepositoryError>>;
}
