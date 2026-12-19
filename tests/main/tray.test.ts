import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ControllerView } from '../../src/core/controller';
import type { DeviceState } from '../../src/shared/types';

const h = vi.hoisted(() => {
  const trayHandlers: Record<string, () => void> = {};
  const tray = {
    on: vi.fn((ev: string, cb: () => void) => { trayHandlers[ev] = cb; }),
    setToolTip: vi.fn(),
    setImage: vi.fn(),
    popUpContextMenu: vi.fn(),
    isDestroyed: vi.fn(() => false),
  };
  return {
    trayHandlers,
    tray,
    TrayCtor: vi.fn(),
    buildFromTemplate: vi.fn((t: unknown[]) => ({ template: t })),
    notifications: [] as { title: string; body: string }[],
    show: vi.fn(),
  };
});

vi.mock('electron', () => ({
  Tray: function (this: unknown, img: unknown) { h.TrayCtor(img); return h.tray; },
  Menu: { buildFromTemplate: h.buildFromTemplate },
  nativeImage: { createFromPath: (p: string) => ({ path: p }) },
  Notification: function (this: { show: () => void }, o: { title: string; body: string }) {
    h.notifications.push(o);
    this.show = h.show;
  },
}));

import { createTrayAdapter } from '../../src/main/tray';

const state = (over: Partial<DeviceState> = {}): DeviceState => ({
  charge: 'Normal', caps: { conservation: true, rapid: true },
  power: { mode: 'Auto', available: ['Auto', 'Cool', 'Performance'] }, readAt: 0, ...over,
});

function setup(view: ControllerView) {
  let current = view;
  const changeCbs: ((v: ControllerView) => void)[] = [];
  const notifyCbs: ((m: string) => void)[] = [];
  const controller = {
    view: () => current,
    refresh: vi.fn(async () => undefined),
    runAction: vi.fn(async () => undefined),
    setCharge: vi.fn(async () => undefined),
    setPower: vi.fn(async () => undefined),
    diagText: vi.fn(async () => ''),
    onChange: (cb: (v: ControllerView) => void) => { changeCbs.push(cb); return () => undefined; },
    onNotify: (cb: (m: string) => void) => { notifyCbs.push(cb); return () => undefined; },
  };
  const onQuit = vi.fn();
  const onSettings = vi.fn();
  const updater = { state: () => ({ status: 'idle' as const, version: null }), activate: vi.fn() };
  createTrayAdapter({ controller, iconPath: (n) => `icons/${n}.png`, onQuit, onSettings, updater });
  return {
    controller, onQuit, onSettings, updater,
    change: (v: ControllerView) => { current = v; changeCbs.forEach((c) => c(v)); },
    notify: (m: string) => notifyCbs.forEach((c) => c(m)),
  };
}

type Tpl = { id: string; enabled: boolean; click?: () => void };
const popped = (): Tpl[] =>
  (h.buildFromTemplate.mock.calls.at(-1)![0] as Tpl[]);

beforeEach(() => {
  h.notifications.length = 0;
  for (const k of Object.keys(h.trayHandlers)) delete h.trayHandlers[k];
  h.tray.on.mockClear(); h.tray.setToolTip.mockClear(); h.tray.setImage.mockClear();
  h.tray.popUpContextMenu.mockClear(); h.buildFromTemplate.mockClear(); h.TrayCtor.mockClear();
});

describe('tray adapter', () => {
  it('left-click runs toggle-conservation', () => {
    const t = setup({ state: state(), error: null, busy: false });
    h.trayHandlers['click']!();
    expect(t.controller.runAction).toHaveBeenCalledWith('toggle-conservation');
  });

  it('right-click pops up the cached menu at once, then starts one refresh', () => {
    const t = setup({ state: state(), error: null, busy: false });
    h.trayHandlers['right-click']!();
    expect(h.tray.popUpContextMenu).toHaveBeenCalledTimes(1);
    expect(t.controller.refresh).toHaveBeenCalledTimes(1);
    expect(h.tray.popUpContextMenu.mock.invocationCallOrder[0]!)
      .toBeLessThan(t.controller.refresh.mock.invocationCallOrder[0]!);
  });

  it('never rebuilds an open menu when the view changes', () => {
    const t = setup({ state: state(), error: null, busy: false });
    h.trayHandlers['right-click']!();
    const built = h.buildFromTemplate.mock.calls.length;
    t.change({ state: state({ charge: 'Conservation' }), error: null, busy: false });
    expect(h.buildFromTemplate.mock.calls.length).toBe(built);
  });

  it('power and charge items set that mode directly', () => {
    const t = setup({ state: state(), error: null, busy: false });
    h.trayHandlers['right-click']!();
    const items = popped();
    items.find((i) => i.id === 'power:Cool')!.click!();
    items.find((i) => i.id === 'charge:Conservation')!.click!();
    expect(t.controller.setPower).toHaveBeenCalledWith('Cool');
    expect(t.controller.setCharge).toHaveBeenCalledWith('Conservation');
    expect(t.controller.runAction).not.toHaveBeenCalled();
  });

  it('Settings, Check for updates and Quit each run their action', () => {
    const t = setup({ state: state(), error: null, busy: false });
    h.trayHandlers['right-click']!();
    for (const id of ['settings', 'update', 'quit']) popped().find((i) => i.id === id)!.click!();
    expect(t.onSettings).toHaveBeenCalledTimes(1);
    expect(t.updater.activate).toHaveBeenCalledTimes(1);
    expect(t.onQuit).toHaveBeenCalledTimes(1);
  });

  it('mouse-enter refreshes with a 5000 ms age', () => {
    const t = setup({ state: state(), error: null, busy: false });
    h.trayHandlers['mouse-enter']!();
    expect(t.controller.refresh).toHaveBeenCalledWith(5000);
  });

  it('tooltip shows both modes and the icon follows the charge mode', () => {
    const t = setup({ state: state({ charge: 'Conservation' }), error: null, busy: false });
    const tip = h.tray.setToolTip.mock.calls.at(-1)![0] as string;
    expect(tip).toContain('Conservation');
    expect(tip).toContain('Auto');
    expect(h.tray.setImage.mock.calls.at(-1)![0]).toEqual({ path: 'icons/tray-conservation.png' });
    t.change({ state: state({ charge: 'RapidCharge' }), error: null, busy: false });
    expect(h.tray.setImage.mock.calls.at(-1)![0]).toEqual({ path: 'icons/tray-rapid.png' });
  });

  it('uses the Normal icon for an unknown mode', () => {
    setup({ state: state({ charge: null }), error: null, busy: false });
    expect(h.TrayCtor.mock.calls[0]![0]).toEqual({ path: 'icons/tray-normal.png' });
  });

  it('shows the not-windows text in the tooltip', () => {
    setup({ state: null, error: 'not-windows', busy: false });
    expect(h.tray.setToolTip.mock.calls.at(-1)![0]).toContain('Needs a Lenovo laptop on Windows');
  });

  it('shows notify messages as a "Lenovo battery" notification', () => {
    const t = setup({ state: state(), error: null, busy: false });
    t.notify('boom');
    expect(h.notifications).toEqual([{ title: 'Lenovo battery', body: 'boom' }]);
    expect(h.show).toHaveBeenCalled();
  });
});
