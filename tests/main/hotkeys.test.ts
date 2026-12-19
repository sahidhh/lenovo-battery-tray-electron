import { beforeEach, describe, expect, it, vi } from 'vitest';

const gs = vi.hoisted(() => ({
  register: vi.fn<(a: string, cb: () => void) => boolean>(),
  unregisterAll: vi.fn(),
}));
vi.mock('electron', () => ({ globalShortcut: gs }));

import { DEFAULT_CONFIG } from '../../src/core/config';
import { REPEAT_GAP_MS, applyHotkeys, clearHotkeys } from '../../src/main/hotkeys';

beforeEach(() => {
  gs.register.mockReset().mockReturnValue(true);
  gs.unregisterAll.mockReset();
});

describe('applyHotkeys', () => {
  it('clears first, registers all three, and routes to run', () => {
    const run = vi.fn();
    const notify = vi.fn();
    expect(applyHotkeys(DEFAULT_CONFIG, { run, notify })).toEqual([]);
    expect(gs.unregisterAll.mock.invocationCallOrder[0]!).toBeLessThan(gs.register.mock.invocationCallOrder[0]!);
    expect(gs.register.mock.calls.map((c) => c[0])).toEqual(['Control+Alt+6', 'Control+Alt+7', 'Control+Alt+8']);
    gs.register.mock.calls[2]![1]();
    expect(run).toHaveBeenCalledWith('power-step');
    expect(notify).not.toHaveBeenCalled();
  });
  it('skips off actions', () => {
    const cfg = { ...DEFAULT_CONFIG, hotkeys: { ...DEFAULT_CONFIG.hotkeys, 'toggle-rapid': '' } };
    applyHotkeys(cfg, { run: vi.fn(), notify: vi.fn() });
    expect(gs.register).toHaveBeenCalledTimes(2);
  });
  it('keeps going after a false or a throw, with one notification listing all failures', () => {
    gs.register.mockImplementation((a) => {
      if (a === 'Control+Alt+6') return false;
      if (a === 'Control+Alt+7') throw new Error('boom');
      return true;
    });
    const notify = vi.fn();
    expect(applyHotkeys(DEFAULT_CONFIG, { run: vi.fn(), notify })).toEqual(['toggle-conservation', 'toggle-rapid']);
    expect(gs.register).toHaveBeenCalledTimes(3);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0]![0]).toContain('Control+Alt+6');
    expect(notify.mock.calls[0]![0]).toContain('Control+Alt+7');
  });
  it('reports an invalid accelerator as failed without registering it', () => {
    const cfg = { ...DEFAULT_CONFIG, hotkeys: { ...DEFAULT_CONFIG.hotkeys, 'power-step': 'Cmd+8' } };
    expect(applyHotkeys(cfg, { run: vi.fn(), notify: vi.fn() })).toEqual(['power-step']);
    expect(gs.register).toHaveBeenCalledTimes(2);
  });
});

describe('a held hotkey', () => {
  it('runs once until the repeats stop, and does not block another action', () => {
    let t = 0;
    const run = vi.fn();
    applyHotkeys(DEFAULT_CONFIG, { run, notify: vi.fn(), now: () => t });
    const [conservation, rapid] = gs.register.mock.calls.map((c) => c[1]);
    conservation!();
    for (t = 500; t <= 6000; t += 33) conservation!();
    expect(run).toHaveBeenCalledTimes(1);
    rapid!();
    expect(run).toHaveBeenLastCalledWith('toggle-rapid');
    t += REPEAT_GAP_MS;
    conservation!();
    expect(run).toHaveBeenCalledTimes(3);
  });
});

describe('clearHotkeys', () => {
  it('unregisters everything', () => {
    clearHotkeys();
    expect(gs.unregisterAll).toHaveBeenCalledTimes(1);
  });
});
