import { describe, expect, it } from 'vitest';
import type { ControllerView } from '../../src/core/controller';
import { buildMenu } from '../../src/core/menu-model';
import {
  initialUpdateState, isUpdateEnabled, nextUpdateState, updateMenuItem, type UpdateEvent, type UpdateState,
} from '../../src/core/update-state';

const run = (s: UpdateState, ...evs: UpdateEvent[]): UpdateState => evs.reduce(nextUpdateState, s);
const idle = initialUpdateState(true);
const view: ControllerView = { state: null, error: null, busy: false };

describe('isUpdateEnabled', () => {
  const ok = { isPackaged: true, platform: 'win32', smoke: false };
  it('is on only for packaged Windows outside smoke', () => {
    expect(isUpdateEnabled(ok)).toBe(true);
    expect(isUpdateEnabled({ ...ok, isPackaged: false })).toBe(false);
    expect(isUpdateEnabled({ ...ok, platform: 'darwin' })).toBe(false);
    expect(isUpdateEnabled({ ...ok, smoke: true })).toBe(false);
  });
});

describe('nextUpdateState', () => {
  it('follows check, available, downloaded', () => {
    expect(run(idle, { type: 'check' }).status).toBe('checking');
    expect(run(idle, { type: 'check' }, { type: 'available', version: '1.2.0' })).toEqual({ status: 'downloading', version: '1.2.0' });
    expect(run(idle, { type: 'check' }, { type: 'available', version: '1.2.0' }, { type: 'downloaded', version: '1.2.0' }))
      .toEqual({ status: 'ready', version: '1.2.0' });
  });
  it('returns to idle when nothing is found', () => {
    expect(run(idle, { type: 'check' }, { type: 'none' }).status).toBe('idle');
  });
  it('a failure allows the next check', () => {
    const failed = run(idle, { type: 'check' }, { type: 'error' });
    expect(failed.status).toBe('failed');
    expect(run(failed, { type: 'check' }).status).toBe('checking');
  });
  it('disabled and ready never change', () => {
    const off = initialUpdateState(false);
    expect(run(off, { type: 'check' })).toBe(off);
    const ready: UpdateState = { status: 'ready', version: '2.0.0' };
    expect(run(ready, { type: 'check' }, { type: 'error' })).toBe(ready);
  });
});

describe('menu', () => {
  it('shows the three labels', () => {
    expect(updateMenuItem(idle).label).toBe('Check for updates');
    expect(updateMenuItem({ status: 'downloading', version: '1.2.0' })).toMatchObject({ label: 'Downloading update', enabled: false });
    expect(updateMenuItem({ status: 'ready', version: '1.2.0' })).toMatchObject({ label: 'Restart to update to 1.2.0', enabled: true });
  });
  it('hides the item when disabled or not given', () => {
    const ids = (u?: UpdateState) => buildMenu(view, u).filter((i) => i.visible).map((i) => i.id);
    expect(ids(initialUpdateState(false))).not.toContain('update');
    expect(ids()).not.toContain('update');
    expect(ids(idle)).toContain('update');
  });
});
