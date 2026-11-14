/**
 * Reglas monetarias compartidas de Fitium.
 *
 * Toda la aplicación opera en pesos colombianos (COP), por lo que los importes
 * se representan como números enteros y nunca usan centavos.
 */
export const MAX_COP_AMOUNT = 99_999_999;

export function isIntegerAmount(value: unknown): value is number {
  return (
    typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value)
  );
}
