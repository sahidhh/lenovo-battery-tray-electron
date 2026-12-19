import type { ControllerView } from '../core/controller';
import type { HotkeyAction } from './types';

export const CHANNELS = {
  getView: 'lbt:get-view',
  saveHotkeys: 'lbt:save-hotkeys',
  setCapturing: 'lbt:set-capturing',
  setOpenAtLogin: 'lbt:set-open-at-login',
  copyDiag: 'lbt:copy-diag',
  state: 'lbt:state',
} as const;

/** The names on `window.api`, in one place so the smoke check and the preload agree. */
export const API_KEYS = ['getView', 'saveHotkeys', 'setCapturing', 'setOpenAtLogin', 'copyDiag', 'onState'] as const;

/** 'unavailable' = not a packaged Windows app, so the login item cannot be set. */
export type LoginState = 'on' | 'off' | 'unavailable';

export interface SettingsView {
  controller: ControllerView;
  hotkeys: Record<HotkeyAction, string>;
  login: LoginState;
  version: string;
}

export type HotkeyResult = { ok: true } | { ok: false; reason: string };
export interface SaveHotkeysResult {
  /** One entry per action. A refused action keeps its previous value. */
  results: Record<HotkeyAction, HotkeyResult>;
  /** The hotkeys now active and saved. */
  hotkeys: Record<HotkeyAction, string>;
}

export interface Api {
  getView(): Promise<SettingsView>;
  saveHotkeys(hotkeys: Record<HotkeyAction, string>): Promise<SaveHotkeysResult>;
  /** Pauses the app's own hotkeys while a field records a combination. */
  setCapturing(on: boolean): Promise<void>;
  setOpenAtLogin(on: boolean): Promise<LoginState>;
  copyDiag(): Promise<void>;
  /** Returns the function that stops the subscription. */
  onState(callback: (view: ControllerView) => void): () => void;
}
