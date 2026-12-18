import type { HotkeyAction } from '../shared/types';

export const HOTKEY_ACTIONS: readonly HotkeyAction[] = ['toggle-conservation', 'toggle-rapid', 'power-step'];

const MAIN_MODS = ['Control', 'Alt', 'Super'] as const;
const NAMED_KEYS = new Set([
  'Space', 'Tab', 'Backspace', 'Delete', 'Insert', 'Return', 'Enter', 'Up', 'Down', 'Left', 'Right',
  'Home', 'End', 'PageUp', 'PageDown', 'Escape', 'Esc', 'Plus',
  ...Array.from({ length: 24 }, (_, i) => `F${i + 1}`),
  ...Array.from({ length: 10 }, (_, i) => `num${i}`),
]);

export type AcceleratorCheck = { ok: true; normalized: string } | { ok: false; reason: string };

function canonicalMod(token: string): 'Control' | 'Alt' | 'Super' | 'Shift' | null {
  switch (token.toLowerCase()) {
    case 'control': case 'ctrl': return 'Control';
    case 'alt': return 'Alt';
    case 'super': return 'Super';
    case 'shift': return 'Shift';
    default: return null;
  }
}

/** Validates one accelerator. `Ctrl` is read as `Control`; other aliases (Cmd, Option, Meta...) are refused. */
export function checkAccelerator(accel: string): AcceleratorCheck {
  const parts = accel.split('+');
  const mods = new Set<string>();
  let key: string | null = null;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i] ?? '';
    if (p === '') {
      // A literal '+' key is written "Plus"; an empty token means a stray separator.
      return { ok: false, reason: `empty part in "${accel}"` };
    }
    const mod = canonicalMod(p);
    if (mod) {
      if (key !== null) return { ok: false, reason: `modifier "${p}" after the key in "${accel}"` };
      if (mods.has(mod)) return { ok: false, reason: `repeated modifier "${p}"` };
      mods.add(mod);
    } else {
      if (key !== null) return { ok: false, reason: `more than one key in "${accel}"` };
      if (i !== parts.length - 1) return { ok: false, reason: `key "${p}" must come last` };
      key = p;
    }
  }
  if (key === null) return { ok: false, reason: 'no key' };
  if (!MAIN_MODS.some((m) => mods.has(m))) return { ok: false, reason: 'needs Control, Alt or Super' };

  let nk: string;
  if (/^[A-Za-z0-9]$/.test(key)) nk = key.toUpperCase();
  else if (/^[-=[\]\\;',./`]$/.test(key)) nk = key;
  else {
    const named = [...NAMED_KEYS].find((k) => k.toLowerCase() === key.toLowerCase());
    if (!named) return { ok: false, reason: `unknown key "${key}"` };
    nk = named;
  }
  const ordered = ['Control', 'Alt', 'Super', 'Shift'].filter((m) => mods.has(m));
  return { ok: true, normalized: [...ordered, nk].join('+') };
}

/**
 * Checks a whole hotkey map. '' means off and is always valid.
 * Returns one message per refused action: a bad accelerator, or a duplicate of an earlier action.
 */
export function validateHotkeys(hotkeys: Record<HotkeyAction, string>): Partial<Record<HotkeyAction, string>> {
  const errors: Partial<Record<HotkeyAction, string>> = {};
  const seen = new Map<string, HotkeyAction>();
  for (const action of HOTKEY_ACTIONS) {
    const accel = hotkeys[action];
    if (accel === '') continue;
    const r = checkAccelerator(accel);
    if (!r.ok) { errors[action] = r.reason; continue; }
    const key = r.normalized.toLowerCase();
    const other = seen.get(key);
    if (other) errors[action] = `same as ${other}`;
    else seen.set(key, action);
  }
  return errors;
}

/** Hotkeys are only registered on Windows, and never in a smoke run. */
export function shouldRegisterHotkeys(argv: readonly string[], platform: string): boolean {
  return platform === 'win32' && !argv.includes('--smoke');
}
