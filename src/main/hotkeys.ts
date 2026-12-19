import { globalShortcut } from 'electron';
import { HOTKEY_ACTIONS, checkAccelerator } from '../core/hotkeys';
import type { AppConfig, HotkeyAction } from '../shared/types';

/** Longer than the slowest Windows key repeat delay (1 s). */
export const REPEAT_GAP_MS = 1100;

export interface HotkeyDeps {
  run: (a: HotkeyAction) => void;
  /** Called at most once per apply, with one message that lists every failed combination. */
  notify: (message: string) => void;
  now?: () => number;
}

/** Clears old registrations, then registers each non-empty accelerator. Returns the failed actions. */
export function applyHotkeys(config: AppConfig, deps: HotkeyDeps): HotkeyAction[] {
  const now = deps.now ?? Date.now;
  globalShortcut.unregisterAll();
  const failed: { action: HotkeyAction; accel: string }[] = [];
  for (const action of HOTKEY_ACTIONS) {
    const accel = config.hotkeys[action];
    if (accel === '') continue;
    const checked = checkAccelerator(accel);
    let ok = false;
    // Windows repeats the shortcut while the keys are held. Each repeat extends the pause.
    let last = -Infinity;
    const fire = (): void => {
      const t = now();
      const repeat = t - last < REPEAT_GAP_MS;
      last = t;
      if (!repeat) deps.run(action);
    };
    if (checked.ok) {
      try {
        ok = globalShortcut.register(checked.normalized, fire);
      } catch {
        ok = false;
      }
    }
    if (!ok) failed.push({ action, accel });
  }
  if (failed.length > 0) {
    deps.notify(`Hotkey not available: ${failed.map((f) => f.accel).join(', ')}`);
  }
  return failed.map((f) => f.action);
}

export function clearHotkeys(): void {
  globalShortcut.unregisterAll();
}
