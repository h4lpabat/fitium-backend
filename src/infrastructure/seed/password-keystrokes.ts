export interface PasswordKeystrokesResult {
  value: string;
  done: boolean;
  cancelled: boolean;
  /**
   * Start of an escape sequence cut by the end of the chunk; pass it back
   * with the next chunk so the rest of the sequence is ignored too.
   */
  pendingEscape: string;
}

const ENTER_KEYS = new Set(['\r', '\n']);
const BACKSPACE_KEYS = new Set(['\u007f', '\b']);
const CTRL_C = '\u0003';
const ESCAPE = '\u001b';
const FIRST_PRINTABLE_CODE_POINT = 0x20;
/** CSI final bytes are in 0x40-0x7E; parameters/intermediates come before. */
const CSI_FINAL_BYTE = /[@-~]/;

/**
 * Applies a raw-mode stdin chunk to the password typed so far. Pure, so the
 * masked prompt can be tested without a terminal:
 * - Enter finishes (anything after it in the chunk is ignored).
 * - Ctrl+C cancels.
 * - Backspace removes one whole code point (never half an emoji).
 * - Other control characters and terminal escape sequences (arrow keys,
 *   function keys, Alt+key) are ignored instead of ending up in the password.
 */
export function applyPasswordKeystrokes(
  current: string,
  chunk: string,
  pendingEscape = '',
): PasswordKeystrokesResult {
  const codePoints = Array.from(current);
  const keys = Array.from(pendingEscape + chunk);
  const finish = (
    done: boolean,
    cancelled: boolean,
    unfinishedEscape = '',
  ): PasswordKeystrokesResult => ({
    value: codePoints.join(''),
    done,
    cancelled,
    pendingEscape: unfinishedEscape,
  });

  for (let index = 0; index < keys.length; index += 1) {
    const key = keys[index];

    if (ENTER_KEYS.has(key)) {
      return finish(true, false);
    }
    if (key === CTRL_C) {
      return finish(false, true);
    }
    if (BACKSPACE_KEYS.has(key)) {
      codePoints.pop();
      continue;
    }
    if (key === ESCAPE) {
      const lastIndex = lastIndexOfEscapeSequence(keys, index);
      if (lastIndex === null) {
        return finish(false, false, keys.slice(index).join(''));
      }
      index = lastIndex;
      continue;
    }
    if (key.codePointAt(0) < FIRST_PRINTABLE_CODE_POINT) continue;

    codePoints.push(key);
  }

  return finish(false, false);
}

/**
 * Index of the last key of the ESC sequence, or `null` when the chunk ends
 * before the sequence does.
 */
function lastIndexOfEscapeSequence(
  keys: string[],
  escapeIndex: number,
): number | null {
  const introducer = keys[escapeIndex + 1];
  if (introducer === undefined) return null;

  if (introducer === '[') {
    // CSI: ESC [ <parameters/intermediates> <final byte>
    for (let index = escapeIndex + 2; index < keys.length; index += 1) {
      if (CSI_FINAL_BYTE.test(keys[index])) return index;
    }
    return null;
  }
  if (introducer === 'O') {
    // SS3: ESC O <one key> (F1-F4 and arrows on some terminals)
    return escapeIndex + 2 < keys.length ? escapeIndex + 2 : null;
  }
  // Alt+key: ESC followed by the key.
  return escapeIndex + 1;
}
