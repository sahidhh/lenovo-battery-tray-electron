/** The parts of a KeyboardEvent this module reads, so tests need no DOM. */
export interface KeyLike {
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
}

export type CaptureResult =
  | { kind: 'set'; value: string }
  | { kind: 'cancel' }
  | { kind: 'clear' }
  | { kind: 'ignore' }
  | { kind: 'invalid'; reason: string };

const MODIFIER_CODES = /^(Control|Shift|Alt|Meta|OS)(Left|Right)$/;

const PUNCTUATION: Record<string, string> = {
  Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';',
  Quote: "'", Comma: ',', Period: '.', Slash: '/', Backquote: '`',
};

const NAMED: Record<string, string> = {
  Space: 'Space', Tab: 'Tab', Backspace: 'Backspace', Delete: 'Delete', Insert: 'Insert',
  Enter: 'Enter', NumpadEnter: 'Enter', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
  Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown',
};

/** The Electron key name for a physical key, or null if it has none. */
function keyName(code: string): string | null {
  let m = /^Key([A-Z])$/.exec(code) ?? /^Digit([0-9])$/.exec(code);
  if (m) return m[1] ?? null;
  m = /^F([0-9]{1,2})$/.exec(code);
  if (m) {
    const n = Number(m[1]);
    return n >= 1 && n <= 24 ? `F${n}` : null;
  }
  m = /^Numpad([0-9])$/.exec(code);
  if (m) return `num${m[1]}`;
  return PUNCTUATION[code] ?? NAMED[code] ?? null;
}

/**
 * Turns one key press into what the hotkey field should do.
 * Uses the physical key (`code`), so Shift and the keyboard layout do not change the digit or letter.
 */
export function captureHotkey(e: KeyLike): CaptureResult {
  if (MODIFIER_CODES.test(e.code)) return { kind: 'ignore' };
  const anyMod = e.ctrlKey || e.altKey || e.shiftKey || e.metaKey;
  if (!anyMod) {
    if (e.code === 'Escape') return { kind: 'cancel' };
    if (e.code === 'Backspace') return { kind: 'clear' };
    if (e.code === 'Tab') return { kind: 'ignore' }; // keep keyboard navigation working
  }
  const name = keyName(e.code);
  if (!name) return { kind: 'invalid', reason: 'That key cannot be used' };
  if (!(e.ctrlKey || e.altKey || e.metaKey)) return { kind: 'invalid', reason: 'Hold Control, Alt or Super with the key' };
  const mods = [e.ctrlKey && 'Control', e.altKey && 'Alt', e.metaKey && 'Super', e.shiftKey && 'Shift'].filter(Boolean);
  return { kind: 'set', value: [...mods, name].join('+') };
}
