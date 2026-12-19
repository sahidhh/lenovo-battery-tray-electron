import { app, clipboard, ipcMain } from 'electron';
import type { ConfigStore } from '../core/config';
import type { Controller } from '../core/controller';
import { HOTKEY_ACTIONS, validateHotkeys } from '../core/hotkeys';
import { CHANNELS, type HotkeyResult, type LoginState, type SaveHotkeysResult, type SettingsView } from '../shared/ipc';
import type { AppConfig, HotkeyAction } from '../shared/types';

export interface IpcDeps {
  controller: Controller;
  store: ConfigStore;
  /** The config loaded at start. The handlers keep the current one. */
  initial: AppConfig;
  /** Registers the hotkeys of a config and returns the actions that failed. Must not notify. */
  applyHotkeys: (config: AppConfig) => HotkeyAction[];
  /** Pauses or resumes every registered hotkey. */
  suspendHotkeys: (on: boolean) => void;
  /** True only for the main frame of the settings window. */
  isTrustedFrame: (frame: unknown) => boolean;
}

interface SenderEvent { senderFrame: unknown }
type Hotkeys = Record<HotkeyAction, string>;

const MAX_ACCEL_LENGTH = 64;

function parseHotkeys(v: unknown): Hotkeys | null {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const keys = Object.keys(o);
  if (keys.length !== HOTKEY_ACTIONS.length || !HOTKEY_ACTIONS.every((a) => keys.includes(a))) return null;
  const out = {} as Hotkeys;
  for (const a of HOTKEY_ACTIONS) {
    const s = o[a];
    if (typeof s !== 'string' || s.length > MAX_ACCEL_LENGTH) return null;
    out[a] = s;
  }
  return out;
}

/** Start at login only works for a packaged app on Windows. */
export function loginState(): LoginState {
  if (!app.isPackaged || process.platform !== 'win32') return 'unavailable';
  return app.getLoginItemSettings().executableWillLaunchAtLogin ? 'on' : 'off';
}

export function setLogin(on: boolean): LoginState {
  if (!app.isPackaged || process.platform !== 'win32') return 'unavailable';
  app.setLoginItemSettings({ openAtLogin: on });
  return loginState();
}

/** Returns `endCapture`: the window calls it when it loses focus, so the hotkeys can never stay paused. */
export function registerIpc(deps: IpcDeps): { endCapture: () => void } {
  const { controller, store, applyHotkeys, suspendHotkeys, isTrustedFrame } = deps;
  let config = deps.initial;
  let capturing = false;
  const setCapturing = (on: boolean): void => { capturing = on; suspendHotkeys(on); };

  const handle = (channel: string, fn: (...args: unknown[]) => unknown): void => {
    ipcMain.handle(channel, async (event: SenderEvent, ...args: unknown[]) => {
      if (!isTrustedFrame(event.senderFrame)) throw new Error('untrusted sender');
      return fn(...args);
    });
  };

  handle(CHANNELS.getView, (...args) => {
    if (args.length !== 0) throw new Error('bad arguments');
    const view: SettingsView = {
      controller: controller.view(),
      hotkeys: config.hotkeys,
      login: loginState(),
      version: app.getVersion(),
    };
    return view;
  });

  handle(CHANNELS.saveHotkeys, (...args) => {
    const incoming = args.length === 1 ? parseHotkeys(args[0]) : null;
    if (!incoming) throw new Error('bad arguments');
    // Registration fails while the hotkeys are paused.
    suspendHotkeys(false);
    try {
      return saveHotkeys(incoming);
    } finally {
      suspendHotkeys(capturing);
    }
  });

  handle(CHANNELS.setCapturing, (...args) => {
    if (args.length !== 1 || typeof args[0] !== 'boolean') throw new Error('bad arguments');
    setCapturing(args[0]);
  });

  handle(CHANNELS.setOpenAtLogin, (...args) => {
    if (args.length !== 1 || typeof args[0] !== 'boolean') throw new Error('bad arguments');
    return setLogin(args[0]);
  });

  handle(CHANNELS.copyDiag, async (...args) => {
    if (args.length !== 0) throw new Error('bad arguments');
    clipboard.writeText(await controller.diagText());
  });

  function saveHotkeys(incoming: Hotkeys): SaveHotkeysResult {
    const previous = config.hotkeys;
    const reasons: Partial<Record<HotkeyAction, string>> = {};
    const candidate: Hotkeys = { ...incoming };

    // Refused combinations keep their old value. Keeping one can collide with a new value, so repeat.
    for (let i = 0; i <= HOTKEY_ACTIONS.length; i++) {
      const errors = validateHotkeys(candidate);
      const bad = Object.keys(errors) as HotkeyAction[];
      if (bad.length === 0) break;
      for (const a of bad) { reasons[a] = errors[a]; candidate[a] = previous[a]; }
    }

    // A combination another program holds fails to register: revert that action and register again.
    const failed = applyHotkeys({ ...config, hotkeys: candidate });
    if (failed.length > 0) {
      for (const a of failed) { reasons[a] = 'already in use by another program'; candidate[a] = previous[a]; }
      const stillFailed = applyHotkeys({ ...config, hotkeys: candidate });
      for (const a of stillFailed) reasons[a] ??= 'could not be registered';
    }

    const next: AppConfig = { ...config, hotkeys: candidate };
    try {
      store.save(next);
      config = next;
    } catch (e) {
      // The file kept the old value, so the active hotkeys go back to it too.
      applyHotkeys(config);
      const why = `could not save: ${e instanceof Error ? e.message : String(e)}`;
      for (const a of HOTKEY_ACTIONS) if (candidate[a] !== previous[a]) reasons[a] = why;
      return result(config.hotkeys, reasons);
    }
    return result(candidate, reasons);
  }

  return { endCapture: () => setCapturing(false) };
}

function result(hotkeys: Hotkeys, reasons: Partial<Record<HotkeyAction, string>>): SaveHotkeysResult {
  const results = {} as Record<HotkeyAction, HotkeyResult>;
  for (const a of HOTKEY_ACTIONS) {
    const reason = reasons[a];
    results[a] = reason === undefined ? { ok: true } : { ok: false, reason };
  }
  return { results, hotkeys: { ...hotkeys } };
}
