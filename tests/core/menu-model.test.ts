import { describe, expect, it } from 'vitest';
import type { ControllerView } from '../../src/core/controller';
import { buildMenu } from '../../src/core/menu-model';
import type { DeviceState } from '../../src/shared/types';

const state = (p: Partial<DeviceState> = {}): DeviceState => ({
  charge: 'Conservation',
  caps: { conservation: true, rapid: true },
  power: { mode: 'Auto', available: ['Auto', 'Cool', 'Performance'] },
  readAt: 0,
  ...p,
});
const view = (s: DeviceState | null, p: Partial<ControllerView> = {}): ControllerView =>
  ({ state: s, error: null, busy: false, ...p });
const shown = (v: ControllerView) => buildMenu(v).filter((i) => i.visible);

describe('buildMenu', () => {
  it('has the documented order and labels', () => {
    expect(shown(view(state())).map((i) => i.label)).toEqual([
      'Battery charging', 'Conservation', 'Rapid charge', 'Normal',
      'Power mode', 'Intelligent Cooling (Auto)', 'Battery Saving (Cool)',
      'Extreme Performance (Performance)', 'Settings', 'Quit',
    ]);
  });

  it('checks the current charge and power mode', () => {
    const checked = buildMenu(view(state())).filter((i) => i.checked).map((i) => i.id);
    expect(checked).toEqual(['charge:Conservation', 'power:Auto']);
  });

  it('uses no radio item while the modes are unknown', () => {
    expect(buildMenu(view(null)).filter((i) => i.type === 'radio')).toEqual([]);
    expect(buildMenu(view(state())).filter((i) => i.type === 'radio')).toHaveLength(6);
  });

  it('hides Rapid charge without the capability', () => {
    const s = state({ caps: { conservation: true, rapid: false } });
    expect(shown(view(s)).map((i) => i.id)).not.toContain('charge:RapidCharge');
  });

  it('follows power.available', () => {
    const s = state({ power: { mode: 'Auto', available: ['Auto', 'Performance'] } });
    const ids = shown(view(s)).map((i) => i.id);
    expect(ids).toContain('power:Auto');
    expect(ids).toContain('power:Performance');
    expect(ids).not.toContain('power:Cool');
  });

  it('hides the whole power section when power is null', () => {
    const ids = shown(view(state({ power: null }))).map((i) => i.id);
    expect(ids.filter((i) => i.includes('power'))).toEqual([]);
  });

  it('disables charge items before the first read', () => {
    const items = shown(view(null));
    expect(items.find((i) => i.id === 'charge:Normal')?.enabled).toBe(false);
    expect(items.find((i) => i.id === 'quit')?.enabled).toBe(true);
  });

  it('keeps Settings and the update item when the driver is missing', () => {
    const items = buildMenu(view(null, { error: 'driver-missing' }), { status: 'idle', version: null });
    expect(items.map((i) => [i.label, i.enabled])).toEqual([
      ['Lenovo Energy driver not found', false], ['Settings', true], ['Check for updates', true], ['Quit', true],
    ]);
  });

  it('shows one disabled item plus Quit when not on Windows', () => {
    const items = buildMenu(view(null, { error: 'not-windows' }));
    expect(items.map((i) => [i.label, i.enabled])).toEqual([
      ['Needs a Lenovo laptop on Windows', false], ['Quit', true],
    ]);
  });
});
