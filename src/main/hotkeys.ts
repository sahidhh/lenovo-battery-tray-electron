import { globalShortcut } from 'electron';
import { HOTKEY_ACTIONS, checkAccelerator } from '../core/hotkeys';
import type { AppConfig, HotkeyAction } from '../shared/types';

export interface HotkeyDeps {
  run: (a: HotkeyAction) => void;
  /** Called at most once per apply, with one message that lists every failed combination. */
  notify: (message: string) => void;
}

/** Clears old registrations, then registers each non-empty accelerator. Returns the failed actions. */
export function applyHotkeys(config: AppConfig, deps: HotkeyDeps): HotkeyAction[] {
  globalShortcut.unregisterAll();
  const failed: { action: HotkeyAction; accel: string }[] = [];
  for (const action of HOTKEY_ACTIONS) {
    const accel = config.hotkeys[action];
    if (accel === '') continue;
    const checked = checkAccelerator(accel);
    let ok = false;
    if (checked.ok) {
      try {
        ok = globalShortcut.register(checked.normalized, () => deps.run(action));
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
