/**
 * Expresiones regulares y límites compartidos por los esquemas de entrada.
 *
 * Se mantienen alineados con las reglas del dominio (`src/domain/entities`)
 * para que un payload inválido se rechace con 400 en la capa HTTP, antes de
 * llegar a los casos de uso y a la base de datos.
 */

/** Caracteres de control: evitan inyección de líneas en logs y datos corruptos. */
export const CONTROL_CHARS_PATTERN = /[\u0000-\u001F\u007F]/;

/** Zero-width y controles bidireccionales: se usan para suplantar texto. */
export const INVISIBLE_CHARS_PATTERN =
  /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/;

/**
 * `true` cuando el texto NO contiene caracteres de control.
 *
 * Se usa con `.refine()` y no con `.regex()`: `.regex()` exige que el patrón
 * coincida, por lo que pasarlo a un patrón de caracteres prohibidos rechazaría
 * los textos válidos.
 */
export function hasNoControlChars(value: string): boolean {
  return !CONTROL_CHARS_PATTERN.test(value);
}

/** `true` cuando el texto NO contiene caracteres invisibles. */
export function hasNoInvisibleChars(value: string): boolean {
  return !INVISIBLE_CHARS_PATTERN.test(value);
}

/**
 * Nombres de personas y categorías: letras Unicode, espacio, guion y
 * apóstrofe. Sin dígitos ni símbolos.
 */
export const PERSON_NAME_PATTERN = /^[\p{L} '\-]+$/u;

/** Exige al menos una letra: impide nombres compuestos solo por símbolos. */
export const HAS_LETTER_PATTERN = /\p{L}/u;

/** Nombres de planes: letras, números y símbolos habituales. */
export const PLAN_NAME_PATTERN = /^[\p{L}\p{N} .,'()\/#%+&°_\-]+$/u;

/**
 * Nombres de productos: letras, números y símbolos habituales. Se excluyen
 * `< > " ` \ { } [ ] | ; : = @ $ * ! ?` para no almacenar payloads que luego
 * puedan interpretarse en otra capa (HTML, SQL, logs).
 */
export const PRODUCT_NAME_PATTERN = /^[\p{L}\p{N} .,'()\/#%+&°®™_\-]+$/u;

/** Impide nombres compuestos solo por símbolos ("---", "..."). */
export const HAS_LETTER_OR_DIGIT_PATTERN = /[\p{L}\p{N}]/u;

/** Correo: una sola `@`, dominio con punto y extensión de 2+ caracteres. */
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * Celular colombiano: 10 dígitos que empiezan por 3. Acepta el prefijo
 * `+57` / `57` y separadores comunes (`300 123 4567`, `+57 300-123-4567`).
 */
export const PHONE_PATTERN =
  /^(?:\+?57[\s.\-()]*)?3\d{2}[\s.\-()]*\d{3}[\s.\-()]*\d{4}$/;

export const PASSWORD_UPPERCASE_PATTERN = /[A-Z]/;
export const PASSWORD_LOWERCASE_PATTERN = /[a-z]/;
export const PASSWORD_DIGIT_PATTERN = /\d/;
export const PASSWORD_SPECIAL_CHAR_PATTERN =
  /[!@#$%^&*(),.?":{}|<>\-_=+\[\]\\\/`~;']/;

/**
 * Máximo monetario permitido en COP (entero, sin centavos). Se reexporta del
 * dominio para que HTTP y entidades usen una sola fuente.
 */
export { MAX_COP_AMOUNT } from 'src/domain/value-objects/money.vo';

/** `email VarChar(150)` en el schema de Prisma. */
export const MAX_EMAIL_LENGTH = 150;

/** Margen para escribir el celular con prefijo país y separadores. */
export const MAX_PHONE_LENGTH = 20;

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 128;
