import { describe, expect, it } from 'vitest';
import { checkAccelerator } from '../../src/core/hotkeys';
import { captureHotkey, type KeyLike } from '../../src/renderer/hotkey-capture';

const key = (code: string, mods: Partial<KeyLike> = {}): KeyLike => ({
  code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...mods,
});

describe('captureHotkey', () => {
  it('records modifiers plus a letter in canonical order', () => {
    expect(captureHotkey(key('KeyK', { ctrlKey: true, altKey: true, shiftKey: true })))
      .toEqual({ kind: 'set', value: 'Control+Alt+Shift+K' });
  });

  it('uses the physical key, so Shift does not change a digit', () => {
    expect(captureHotkey(key('Digit6', { ctrlKey: true, altKey: true, shiftKey: true })))
      .toEqual({ kind: 'set', value: 'Control+Alt+Shift+6' });
  });

  it('maps the meta key to Super', () => {
    expect(captureHotkey(key('KeyA', { metaKey: true }))).toEqual({ kind: 'set', value: 'Super+A' });
  });

  it.each([
    ['F5', 'F5'], ['ArrowUp', 'Up'], ['PageDown', 'PageDown'], ['Space', 'Space'],
    ['Numpad3', 'num3'], ['Minus', '-'], ['Backquote', '`'], ['Slash', '/'],
  ])('maps %s to %s', (code, name) => {
    expect(captureHotkey(key(code, { ctrlKey: true }))).toEqual({ kind: 'set', value: `Control+${name}` });
  });

  it('ignores a modifier pressed alone', () => {
    for (const code of ['ControlLeft', 'ShiftRight', 'AltLeft', 'MetaLeft', 'OSRight']) {
      expect(captureHotkey(key(code, { ctrlKey: true }))).toEqual({ kind: 'ignore' });
    }
  });

  it('Escape cancels and Backspace turns the action off', () => {
    expect(captureHotkey(key('Escape'))).toEqual({ kind: 'cancel' });
    expect(captureHotkey(key('Backspace'))).toEqual({ kind: 'clear' });
  });

  it('records Backspace with a modifier as a combination', () => {
    expect(captureHotkey(key('Backspace', { ctrlKey: true }))).toEqual({ kind: 'set', value: 'Control+Backspace' });
  });

  it('lets a bare Tab move focus', () => {
    expect(captureHotkey(key('Tab'))).toEqual({ kind: 'ignore' });
  });

  it('refuses a key without Control, Alt or Super, with a reason', () => {
    expect(captureHotkey(key('KeyK'))).toEqual({ kind: 'invalid', reason: 'Hold Control, Alt or Super with the key' });
    expect(captureHotkey(key('KeyK', { shiftKey: true })).kind).toBe('invalid');
  });

  it('refuses a key it cannot name', () => {
    expect(captureHotkey(key('MediaPlayPause', { ctrlKey: true })).kind).toBe('invalid');
  });

  it('only produces accelerators the main process accepts', () => {
    const codes = ['KeyZ', 'Digit0', 'F24', 'Numpad9', 'Enter', 'Delete', 'Equal', 'BracketLeft', 'Quote'];
    for (const code of codes) {
      const r = captureHotkey(key(code, { ctrlKey: true, altKey: true }));
      expect(r.kind).toBe('set');
      if (r.kind === 'set') expect(checkAccelerator(r.value).ok).toBe(true);
    }
  });
});
