import { mkdirSync, readFileSync, renameSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { AppConfig, HotkeyAction } from '../shared/types';
import { HOTKEY_ACTIONS, validateHotkeys } from './hotkeys';

export const DEFAULT_CONFIG: AppConfig = {
  hotkeys: {
    'toggle-conservation': 'Control+Alt+6',
    'toggle-rapid': 'Control+Alt+7',
    'power-step': 'Control+Alt+8',
  },
  pollSeconds: 0,
};

export function normalizePollSeconds(v: unknown): number {
  return typeof v === 'number' && Number.isInteger(v) && (v === 0 || (v >= 10 && v <= 3600)) ? v : 0;
}

/** Merges over the defaults. Unknown keys are dropped; a bad or duplicate hotkey falls back to its default, then to off. */
export function validateConfig(input: unknown): AppConfig {
  const obj = typeof input === 'object' && input !== null && !Array.isArray(input)
    ? (input as Record<string, unknown>) : {};
  const rawKeys = typeof obj.hotkeys === 'object' && obj.hotkeys !== null && !Array.isArray(obj.hotkeys)
    ? (obj.hotkeys as Record<string, unknown>) : {};
  const hotkeys = { ...DEFAULT_CONFIG.hotkeys };
  for (const a of HOTKEY_ACTIONS) {
    if (typeof rawKeys[a] === 'string') hotkeys[a] = rawKeys[a];
  }
  // Refused entries go back to the default; if that still collides, the action is off.
  // A default can collide with a later entry, so repeat until the map is clean.
  for (;;) {
    const [a] = Object.keys(validateHotkeys(hotkeys)) as HotkeyAction[];
    if (!a) break;
    hotkeys[a] = hotkeys[a] === DEFAULT_CONFIG.hotkeys[a] ? '' : DEFAULT_CONFIG.hotkeys[a];
  }
  return { hotkeys, pollSeconds: normalizePollSeconds(obj.pollSeconds) };
}

export interface LoadResult { config: AppConfig; warning: string | null }
export interface ConfigStore {
  /** Never throws and never writes. Bad JSON gives the defaults and one warning. */
  load(): LoadResult;
  save(config: AppConfig): void;
}

export function createConfigStore(path: string): ConfigStore {
  return {
    load() {
      let text: string;
      try {
        text = readFileSync(path, 'utf8');
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { config: validateConfig(null), warning: null };
        return { config: validateConfig(null), warning: `Could not read config.json: ${(e as Error).message}` };
      }
      try {
        // Windows editors can save a byte order mark, which JSON.parse refuses.
        const parsed: unknown = JSON.parse(text.replace(/^\uFEFF/, ''));
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error('not an object');
        return { config: validateConfig(parsed), warning: null };
      } catch {
        return { config: validateConfig(null), warning: 'config.json is not valid JSON; using defaults until you save' };
      }
    },
    save(config) {
      const clean = validateConfig(config);
      mkdirSync(dirname(path), { recursive: true });
      const tmp = join(dirname(path), `.config.json.${process.pid}.tmp`);
      try {
        writeFileSync(tmp, `${JSON.stringify(clean, null, 2)}\n`, 'utf8');
        renameSync(tmp, path);
      } catch (e) {
        rmSync(tmp, { force: true });
        throw e;
      }
    },
  };
}
