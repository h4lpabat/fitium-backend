export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

/** Datos estructurados de una entrada: ids, importes, conteos, códigos. */
export type LogData = Record<string, unknown>;

/**
 * Puerto de logging estructurado de la aplicación. Es una clase abstracta para
 * poder usarla directamente como token de inyección de Nest
 * (`constructor(private readonly logger: AppLogger)`), y las capas de
 * aplicación/dominio no dependen de ninguna implementación concreta.
 *
 * Reglas de uso (obligatorias):
 * - `event`: nombre estable, en minúsculas y separado por puntos
 *   (`sale.registered`, `membership.expiration.completed`). Es lo que se usa
 *   para buscar/alertar: no interpolar valores en él.
 * - `data`: objeto plano con ids, importes, conteos, códigos y duraciones.
 *   Nada de entidades completas.
 * - NUNCA registrar contraseñas, tokens (access/refresh), hashes, secretos,
 *   cabeceras `Authorization` ni cookies. La implementación redacta claves con
 *   esos nombres, pero es una red de seguridad, no una licencia.
 * - NUNCA registrar datos personales de clientes/usuarios (nombres, emails,
 *   teléfonos, documentos): solo sus ids.
 * - `error`: el error original (Error, ApplicationError, …); la implementación
 *   extrae name/message/code/stack y la causa.
 * - Los métodos nunca lanzan: un fallo de logging no puede romper una
 *   operación.
 *
 * El `requestId` y el `userId` de la petición HTTP en curso los añade la
 * implementación automáticamente: no hace falta pasarlos en `data`.
 */
export abstract class AppLogger {
  abstract debug(event: string, data?: LogData, error?: unknown): void;
  abstract info(event: string, data?: LogData, error?: unknown): void;
  abstract warn(event: string, data?: LogData, error?: unknown): void;
  abstract error(event: string, data?: LogData, error?: unknown): void;
}
