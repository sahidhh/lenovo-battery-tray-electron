import { describe, expect, it, vi } from 'vitest';
import { BatteryError, type BatteryClient } from '../../src/core/battery-client';
import { createController } from '../../src/core/controller';
import type { DeviceState } from '../../src/shared/types';

const st = (p: Partial<DeviceState> = {}): DeviceState => ({
  charge: 'Normal',
  caps: { conservation: true, rapid: true },
  power: { mode: 'Auto', available: ['Auto', 'Cool', 'Performance'] },
  readAt: 1000,
  ...p,
});

function fakeClient(p: Partial<BatteryClient> = {}) {
  const c = {
    read: vi.fn(async () => st()),
    diagText: vi.fn(async () => 'diag'),
    setCharge: vi.fn(async (m) => m),
    toggle: vi.fn(async () => 'Conservation' as const),
    setPower: vi.fn(async (m) => m),
    stepPower: vi.fn(async () => 'Cool' as const),
    ...p,
  };
  return c as typeof c & BatteryClient;
}
const deferred = <T>() => {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
};
const collect = (ctl: ReturnType<typeof createController>) => {
  const msgs: string[] = [];
  ctl.onNotify((m) => msgs.push(m));
  return msgs;
};

describe('refresh', () => {
  it('reads and stores the state', async () => {
    const ctl = createController(fakeClient(), () => 1000);
    await ctl.refresh();
    expect(ctl.view().state?.charge).toBe('Normal');
  });

  it('skips when readAt is newer than the max age', async () => {
    const c = fakeClient();
    const ctl = createController(c, () => 1000 + 4000);
    await ctl.refresh();
    await ctl.refresh(5000);
    expect(c.read).toHaveBeenCalledTimes(1);
  });

  it('reads again when the state is older than the max age', async () => {
    const c = fakeClient();
    const ctl = createController(c, () => 1000 + 6000);
    await ctl.refresh();
    await ctl.refresh(5000);
    expect(c.read).toHaveBeenCalledTimes(2);
  });

  it('makes one read for two calls at once', async () => {
    const c = fakeClient();
    const ctl = createController(c, () => 1000);
    await Promise.all([ctl.refresh(), ctl.refresh()]);
    expect(c.read).toHaveBeenCalledTimes(1);
  });

  it('sets the error and notifies once on driver-missing', async () => {
    const c = fakeClient({ read: vi.fn(async () => { throw new BatteryError('driver-missing', 'x'); }) });
    const ctl = createController(c);
    const msgs = collect(ctl);
    await ctl.refresh();
    await ctl.refresh();
    expect(ctl.view().error).toBe('driver-missing');
    expect(msgs).toEqual(['Lenovo Energy driver not found']);
  });
});

describe('writes', () => {
  it('updates the state from the returned mode with no second client call', async () => {
    const c = fakeClient();
    const ctl = createController(c, () => 2000);
    await ctl.refresh();
    await ctl.setCharge('RapidCharge');
    expect(ctl.view().state?.charge).toBe('RapidCharge');
    expect(ctl.view().state?.readAt).toBe(2000);
    expect(c.read).toHaveBeenCalledTimes(1);
  });

  it('sets the power mode from the returned name', async () => {
    const ctl = createController(fakeClient());
    await ctl.refresh();
    await ctl.setPower('Performance');
    expect(ctl.view().state?.power?.mode).toBe('Performance');
  });

  it('notifies once, reads again and shows the real mode on a failed write', async () => {
    const c = fakeClient({
      setCharge: vi.fn(async () => { throw new BatteryError('firmware-ignored', 'state is Normal'); }),
    });
    const ctl = createController(c);
    const msgs = collect(ctl);
    await ctl.refresh();
    vi.mocked(c.read).mockResolvedValueOnce(st({ charge: 'Conservation' }));
    await ctl.setCharge('RapidCharge');
    expect(msgs).toEqual(['Firmware ignored RapidCharge']);
    expect(c.read).toHaveBeenCalledTimes(2);
    expect(ctl.view().state?.charge).toBe('Conservation');
    expect(ctl.view().busy).toBe(false);
  });

  it('never rejects', async () => {
    const c = fakeClient({ toggle: vi.fn(async () => { throw new Error('boom'); }) });
    const ctl = createController(c);
    await expect(ctl.runAction('toggle-rapid')).resolves.toBeUndefined();
  });
});

describe('runAction', () => {
  it('ignores the same action while it runs', async () => {
    const d = deferred<'Conservation'>();
    const c = fakeClient({ toggle: vi.fn(() => d.promise) });
    const ctl = createController(c);
    const first = ctl.runAction('toggle-conservation');
    await ctl.runAction('toggle-conservation');
    expect(ctl.view().busy).toBe(true);
    d.resolve('Conservation');
    await first;
    expect(c.toggle).toHaveBeenCalledTimes(1);
    expect(ctl.view().busy).toBe(false);
  });

  it('notifies the new power mode label after power-step', async () => {
    const ctl = createController(fakeClient());
    const msgs = collect(ctl);
    await ctl.refresh();
    await ctl.runAction('power-step');
    expect(msgs).toEqual(['Power mode: Battery Saving (Cool)']);
    expect(ctl.view().state?.power?.mode).toBe('Cool');
  });

  it('applies a toggle result to the charge mode', async () => {
    const ctl = createController(fakeClient());
    await ctl.refresh();
    await ctl.runAction('toggle-conservation');
    expect(ctl.view().state?.charge).toBe('Conservation');
  });
});

describe('createController(null)', () => {
  it('reports not-windows and does nothing', async () => {
    const ctl = createController(null);
    await ctl.refresh();
    await ctl.runAction('power-step');
    await ctl.setCharge('Normal');
    expect(ctl.view()).toEqual({ state: null, error: 'not-windows', busy: false });
  });
});
