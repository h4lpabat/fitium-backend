import { createHmac } from 'node:crypto';

/** Longitud (hex) de la huella: 64 bits, suficiente para correlacionar. */
const FINGERPRINT_HEX_LENGTH = 16;

/** Etiqueta de separación de dominio para derivar la clave de huellas. */
const KEY_DERIVATION_LABEL = 'fitium:log:login-fingerprint:v1';

/**
 * Huella corta y no reversible del identificador de un intento de login
 * (el correo normalizado), para correlacionar intentos fallidos en los logs
 * SIN registrar el correo.
 *
 * Por qué HMAC con clave y no sha256 a secas: los correos son adivinables; con
 * un sha256 sin clave cualquiera que lea los logs podría probar candidatos
 * ("¿es admin@gimnasio.com?") y enumerar cuentas atacadas. Con HMAC solo quien
 * tiene la clave del servidor puede calcular la huella de un correo concreto
 * (p. ej. para buscar en los logs los intentos contra una cuenta).
 *
 * Truncado a 64 bits: basta para distinguir cuentas y no aporta material útil
 * para atacar la clave. Nunca lanza: una entrada no válida da la huella de "".
 */
export function loginFingerprint(identifier: string, key: string): string {
  const normalized =
    typeof identifier === 'string' ? identifier.trim().toLowerCase() : '';

  return createHmac('sha256', key)
    .update(normalized, 'utf8')
    .digest('hex')
    .slice(0, FINGERPRINT_HEX_LENGTH);
}

/**
 * Deriva la clave de huellas a partir de un secreto del servidor (hoy
 * `JWT_ACCESS_SECRET`) con HMAC y una etiqueta propia: la clave resultante no
 * revela el secreto ni sirve para firmar tokens. Cambiar el secreto cambia las
 * huellas (solo afecta a la correlación con logs anteriores).
 */
export function deriveLoginFingerprintKey(secret: string): string {
  if (typeof secret !== 'string' || secret.trim().length === 0) {
    throw new Error('Se requiere un secreto para derivar la clave de huellas');
  }

  return createHmac('sha256', secret)
    .update(KEY_DERIVATION_LABEL, 'utf8')
    .digest('hex');
}
