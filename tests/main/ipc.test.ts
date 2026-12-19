import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  handlers: new Map<string, (e: { senderFrame: unknown }, ...a: unknown[]) => Promise<unknown>>(),
  writeText: vi.fn(),
  app: {
    isPackaged: true,
    getVersion: () => '1.2.3',
    setLoginItemSettings: vi.fn(),
    getLoginItemSettings: vi.fn(() => ({ executableWillLaunchAtLogin: true })),
  },
}));

vi.mock('electron', () => ({
  app: h.app,
  clipboard: { writeText: h.writeText },
  ipcMain: {
    handle: (c: string, fn: (e: { senderFrame: unknown }, ...a: unknown[]) => Promise<unknown>) => { h.handlers.set(c, fn); },
    removeHandler: (c: string) => { h.handlers.delete(c); },
  },
}));

import { DEFAULT_CONFIG } from '../../src/core/config';
import type { ConfigStore } from '../../src/core/config';
import type { ControllerView } from '../../src/core/controller';
import { registerIpc } from '../../src/main/ipc';
import { CHANNELS, type SaveHotkeysResult, type SettingsView } from '../../src/shared/ipc';
import type { AppConfig, HotkeyAction } from '../../src/shared/types';

const FRAME = { id: 'main' };
const view: ControllerView = { state: null, error: null, busy: false };
const setPlatform = (p: string): void => { Object.defineProperty(process, 'platform', { value: p }); };
const realPlatform = process.platform;

function setup(failing: string[] = []) {
  const save = vi.fn();
  const store: ConfigStore = { load: () => ({ config: DEFAULT_CONFIG, warning: null }), save };
  const applied: AppConfig[] = [];
  const applyHotkeys = vi.fn((cfg: AppConfig): HotkeyAction[] => {
    applied.push(cfg);
    return (Object.keys(cfg.hotkeys) as HotkeyAction[]).filter((a) => failing.includes(cfg.hotkeys[a]));
  });
  const controller = {
    view: () => view, refresh: vi.fn(), runAction: vi.fn(), setCharge: vi.fn(), setPower: vi.fn(),
    diagText: vi.fn(async () => 'diag text'), onChange: vi.fn(), onNotify: vi.fn(),
  };
  const suspendHotkeys = vi.fn();
  const { endCapture } = registerIpc({
    controller, store, initial: DEFAULT_CONFIG, applyHotkeys, suspendHotkeys, isTrustedFrame: (f) => f === FRAME,
  });
  return { save, applied, applyHotkeys, suspendHotkeys, endCapture, controller };
}
const call = (channel: string, ...args: unknown[]) => h.handlers.get(channel)!({ senderFrame: FRAME }, ...args);

beforeEach(() => {
  h.handlers.clear();
  h.writeText.mockReset();
  h.app.isPackaged = true;
  h.app.setLoginItemSettings.mockReset();
  h.app.getLoginItemSettings.mockReset().mockReturnValue({ executableWillLaunchAtLogin: true });
  setPlatform('win32');
});
afterAll(() => setPlatform(realPlatform));

describe('sender and argument checks', () => {
  const calls: [string, unknown[]][] = [
    [CHANNELS.getView, []],
    [CHANNELS.saveHotkeys, [DEFAULT_CONFIG.hotkeys]],
    [CHANNELS.setCapturing, [true]],
    [CHANNELS.setOpenAtLogin, [true]],
    [CHANNELS.copyDiag, []],
  ];
  it.each(calls)('%s refuses a foreign frame', async (channel, args) => {
    const t = setup();
    await expect(h.handlers.get(channel)!({ senderFrame: { id: 'sub' } }, ...args)).rejects.toThrow('untrusted sender');
    await expect(h.handlers.get(channel)!({ senderFrame: null }, ...args)).rejects.toThrow('untrusted sender');
    expect(t.save).not.toHaveBeenCalled();
    expect(t.controller.diagText).not.toHaveBeenCalled();
    expect(t.suspendHotkeys).not.toHaveBeenCalled();
    expect(h.app.setLoginItemSettings).not.toHaveBeenCalled();
    expect(h.writeText).not.toHaveBeenCalled();
  });

  const bad: [string, unknown[]][] = [
    [CHANNELS.getView, ['x']],
    [CHANNELS.saveHotkeys, []],
    [CHANNELS.saveHotkeys, ['Control+Alt+1']],
    [CHANNELS.saveHotkeys, [{ ...DEFAULT_CONFIG.hotkeys, extra: 'Control+Alt+1' }]],
    [CHANNELS.saveHotkeys, [{ 'toggle-conservation': 'a', 'toggle-rapid': 'b' }]],
    [CHANNELS.saveHotkeys, [{ ...DEFAULT_CONFIG.hotkeys, 'power-step': 5 }]],
    [CHANNELS.saveHotkeys, [{ ...DEFAULT_CONFIG.hotkeys, 'power-step': 'x'.repeat(100) }]],
    [CHANNELS.setCapturing, ['yes']],
    [CHANNELS.setOpenAtLogin, []],
    [CHANNELS.setOpenAtLogin, ['yes']],
    [CHANNELS.setOpenAtLogin, [true, true]],
    [CHANNELS.copyDiag, ['C:\\x']],
  ];
  it.each(bad)('%s refuses bad arguments %j', async (channel, args) => {
    const t = setup();
    await expect(call(channel, ...args)).rejects.toThrow('bad arguments');
    expect(t.save).not.toHaveBeenCalled();
    expect(t.applyHotkeys).not.toHaveBeenCalled();
    expect(h.app.setLoginItemSettings).not.toHaveBeenCalled();
    expect(h.writeText).not.toHaveBeenCalled();
  });
});

describe('getView', () => {
  it('returns controller view, hotkeys, login state and version', async () => {
    setup();
    const v = (await call(CHANNELS.getView)) as SettingsView;
    expect(v).toEqual({
      controller: view, hotkeys: DEFAULT_CONFIG.hotkeys, login: 'on', version: '1.2.3',
    });
  });
});

describe('saveHotkeys', () => {
  it('applies and saves valid hotkeys, with ok for each action', async () => {
    const t = setup();
    const next = { ...DEFAULT_CONFIG.hotkeys, 'power-step': 'Control+Alt+9' };
    const r = (await call(CHANNELS.saveHotkeys, next)) as SaveHotkeysResult;
    expect(r.results['power-step']).toEqual({ ok: true });
    expect(r.hotkeys).toEqual(next);
    expect(t.save).toHaveBeenCalledWith({ ...DEFAULT_CONFIG, hotkeys: next });
    expect(t.applied.at(-1)!.hotkeys).toEqual(next);
  });

  it('refuses an invalid combination with its reason and keeps the previous value', async () => {
    const t = setup();
    const r = (await call(CHANNELS.saveHotkeys, { ...DEFAULT_CONFIG.hotkeys, 'toggle-rapid': 'Cmd+7' })) as SaveHotkeysResult;
    expect(r.results['toggle-rapid']).toMatchObject({ ok: false });
    expect(r.hotkeys['toggle-rapid']).toBe('Control+Alt+7');
    expect(t.save).toHaveBeenCalledWith(DEFAULT_CONFIG);
  });

  it('refuses a duplicate of another action', async () => {
    setup();
    const r = (await call(CHANNELS.saveHotkeys, { ...DEFAULT_CONFIG.hotkeys, 'power-step': 'Control+Alt+6' })) as SaveHotkeysResult;
    expect(r.results['power-step']).toEqual({ ok: false, reason: 'same as toggle-conservation' });
    expect(r.hotkeys['power-step']).toBe('Control+Alt+8');
  });

  it('reverts a taken combination, keeps the old one active and saved, and still saves the rest', async () => {
    const t = setup(['Control+Alt+9']);
    const next = { ...DEFAULT_CONFIG.hotkeys, 'power-step': 'Control+Alt+9', 'toggle-rapid': 'Control+Alt+5' };
    const r = (await call(CHANNELS.saveHotkeys, next)) as SaveHotkeysResult;
    expect(r.results['power-step']).toMatchObject({ ok: false });
    expect(r.results['toggle-rapid']).toEqual({ ok: true });
    expect(r.hotkeys).toEqual({ ...DEFAULT_CONFIG.hotkeys, 'toggle-rapid': 'Control+Alt+5' });
    expect(t.applied.at(-1)!.hotkeys['power-step']).toBe('Control+Alt+8');
    expect(t.save).toHaveBeenCalledWith({ ...DEFAULT_CONFIG, hotkeys: r.hotkeys });
  });

  it('keeps the old hotkeys active when the save fails', async () => {
    const t = setup();
    t.save.mockImplementation(() => { throw new Error('disk full'); });
    const r = (await call(CHANNELS.saveHotkeys, { ...DEFAULT_CONFIG.hotkeys, 'power-step': 'Control+Alt+9' })) as SaveHotkeysResult;
    expect(r.results['power-step']).toEqual({ ok: false, reason: 'could not save: disk full' });
    expect(r.hotkeys).toEqual(DEFAULT_CONFIG.hotkeys);
    expect(t.applied.at(-1)!.hotkeys).toEqual(DEFAULT_CONFIG.hotkeys);
  });
});

describe('setCapturing', () => {
  it('resumes the hotkeys for a save, then pauses again while the field is still active', async () => {
    const t = setup();
    await call(CHANNELS.setCapturing, true);
    await call(CHANNELS.saveHotkeys, { ...DEFAULT_CONFIG.hotkeys, 'power-step': 'Control+Alt+9' });
    expect(t.suspendHotkeys.mock.calls).toEqual([[true], [false], [true]]);
    expect(t.suspendHotkeys.mock.invocationCallOrder[1]!).toBeLessThan(t.applyHotkeys.mock.invocationCallOrder[0]!);
    t.endCapture();
    expect(t.suspendHotkeys).toHaveBeenLastCalledWith(false);
  });
});

describe('setOpenAtLogin', () => {
  it('sets the login item and reads the real state back', async () => {
    setup();
    h.app.getLoginItemSettings.mockReturnValue({ executableWillLaunchAtLogin: false });
    expect(await call(CHANNELS.setOpenAtLogin, true)).toBe('off');
    expect(h.app.setLoginItemSettings).toHaveBeenCalledWith({ openAtLogin: true });
  });
  it('is unavailable when not packaged or not on Windows, without touching the login item', async () => {
    setup();
    h.app.isPackaged = false;
    expect(await call(CHANNELS.setOpenAtLogin, true)).toBe('unavailable');
    h.app.isPackaged = true;
    setPlatform('darwin');
    expect(await call(CHANNELS.setOpenAtLogin, true)).toBe('unavailable');
    expect(((await call(CHANNELS.getView)) as SettingsView).login).toBe('unavailable');
    expect(h.app.setLoginItemSettings).not.toHaveBeenCalled();
  });
});

describe('copyDiag', () => {
  it('puts the diagnostics text on the clipboard from main', async () => {
    setup();
    await call(CHANNELS.copyDiag);
    expect(h.writeText).toHaveBeenCalledWith('diag text');
  });
  it('fails and leaves the clipboard alone when diagnostics fail', async () => {
    const t = setup();
    t.controller.diagText.mockRejectedValueOnce(new Error('PowerShell timed out'));
    await expect(call(CHANNELS.copyDiag)).rejects.toThrow('PowerShell timed out');
    expect(h.writeText).not.toHaveBeenCalled();
  });
});
