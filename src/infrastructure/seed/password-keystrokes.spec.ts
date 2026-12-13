import { applyPasswordKeystrokes } from './password-keystrokes';

describe('applyPasswordKeystrokes', () => {
  it('appends printable characters, including pasted text', () => {
    expect(applyPasswordKeystrokes('Gim', 'nasio#2026')).toEqual({
      value: 'Gimnasio#2026',
      done: false,
      cancelled: false,
      pendingEscape: '',
    });
  });

  it.each([
    ['carriage return', '\r'],
    ['line feed', '\n'],
  ])('finishes on %s and ignores whatever comes after it', (_label, enter) => {
    expect(applyPasswordKeystrokes('abc', `d${enter}ef`)).toEqual({
      value: 'abcd',
      done: true,
      cancelled: false,
      pendingEscape: '',
    });
  });

  it('cancels on Ctrl+C', () => {
    const result = applyPasswordKeystrokes('abc', 'd\u0003e');

    expect(result.cancelled).toBe(true);
    expect(result.done).toBe(false);
  });

  it.each([
    ['DEL', '\u007f'],
    ['BS', '\b'],
  ])('removes the last character on backspace (%s)', (_label, backspace) => {
    expect(applyPasswordKeystrokes('abc', backspace).value).toBe('ab');
  });

  it('does nothing on backspace when empty', () => {
    expect(applyPasswordKeystrokes('', '\u007f\u007f').value).toBe('');
  });

  it('removes a whole emoji (surrogate pair) on backspace', () => {
    expect(applyPasswordKeystrokes('ab\u{1F600}', '\u007f').value).toBe('ab');
  });

  it.each([
    ['tab', '\t'],
    ['Ctrl+D', '\u0004'],
    ['NUL', '\u0000'],
    ['Ctrl+U', '\u0015'],
  ])('ignores control characters (%s)', (_label, control) => {
    expect(applyPasswordKeystrokes('ab', `${control}c`).value).toBe('abc');
  });

  it.each([
    ['left arrow', '\u001b[D'],
    ['up arrow', '\u001b[A'],
    ['delete key', '\u001b[3~'],
    ['shift+arrow', '\u001b[1;2C'],
    ['F1 (SS3)', '\u001bOP'],
    ['Alt+x', '\u001bx'],
  ])('ignores escape sequences (%s)', (_label, sequence) => {
    expect(applyPasswordKeystrokes('ab', `${sequence}c`).value).toBe('abc');
    expect(applyPasswordKeystrokes('ab', sequence).value).toBe('ab');
  });

  it('ignores a lone Escape key press', () => {
    expect(applyPasswordKeystrokes('ab', '\u001b').value).toBe('ab');
  });

  it('keeps accented letters typed by the user', () => {
    expect(applyPasswordKeystrokes('', 'Ñandú#2026').value).toBe('Ñandú#2026');
  });

  it('ignores an escape sequence split across two input chunks', () => {
    const first = applyPasswordKeystrokes('ab', '\u001b');
    const second = applyPasswordKeystrokes(
      first.value,
      '[Dc',
      first.pendingEscape,
    );

    expect(second.value).toBe('abc');
    expect(second.pendingEscape).toBe('');
  });

  it('ignores a CSI sequence whose final byte arrives in the next chunk', () => {
    const first = applyPasswordKeystrokes('ab', '\u001b[1;');
    const second = applyPasswordKeystrokes(
      first.value,
      '2Cc',
      first.pendingEscape,
    );

    expect(second.value).toBe('abc');
  });
});
